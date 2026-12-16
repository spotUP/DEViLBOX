import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { ATEK303_PARAMS, atek303ParamIndex } from '../atek303Params';
import { ATEK303_PRESETS } from '../atek303Presets';

interface Atek303Module {
  _atek303_create(sr: number): number;
  _atek303_process(h: number, l: number, r: number, n: number): void;
  /** mode: -1 keyboard (held key = slide), 0 TD-3 retrigger, 1 slide, 2 hammer */
  _atek303_note_on(h: number, note: number, vel: number, mode: number): void;
  _atek303_note_off(h: number, note: number): void;
  _atek303_set_param(h: number, i: number, v: number): void;
  _atek303_get_param(h: number, i: number): number;
  _atek303_get_num_params(): number;
  _atek303_get_tele(h: number, i: number): number;
  _malloc(n: number): number;
  HEAPF32: Float32Array;
}

const dir = resolve(__dirname, '../../../../public/atek303');
const SR = 48000;

/** A fresh module per engine: fx.c keeps its state in file statics, one engine per instance (as one worklet node) */
async function load(): Promise<Atek303Module> {
  const factory = new Function(`${readFileSync(resolve(dir, 'Atek303.js'), 'utf8')}\nreturn createAtek303;`)() as
    (cfg: { wasmBinary: Uint8Array }) => Promise<Atek303Module>;
  return factory({ wasmBinary: readFileSync(resolve(dir, 'Atek303.wasm')) });
}

/** Left channel of `blocks` 128-frame blocks */
function render(m: Atek303Module, h: number, l: number, r: number, blocks: number): Float32Array {
  const out = new Float32Array(blocks * 128);
  for (let b = 0; b < blocks; b++) {
    m._atek303_process(h, l, r, 128);
    out.set(m.HEAPF32.subarray(l >> 2, (l >> 2) + 128), b * 128);
  }
  return out;
}
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

/** Fundamental by autocorrelation peak over 30..1000 Hz lags */
function pitchHz(x: Float32Array): number {
  let best = 0, bestLag = 0;
  for (let lag = Math.floor(SR / 1000); lag < SR / 30; lag++) {
    let s = 0;
    for (let i = 0; i + lag < x.length; i++) s += x[i] * x[i + lag];
    if (s > best) { best = s; bestLag = lag; }
  }
  return SR / bestLag;
}

async function engine(params: Record<string, number> = {}) {
  const m = await load();
  const h = m._atek303_create(SR);
  const l = m._malloc(512), r = m._malloc(512);
  for (const [k, v] of Object.entries(params)) m._atek303_set_param(h, atek303ParamIndex(k), v);
  return { m, h, l, r, run: (blocks: number) => render(m, h, l, r, blocks) };
}

/** Saw, open filter, no drift: a clean pitch */
const BRIGHT = { wave: 0, cutoff: 0.8, resonance: 0, envMod: 0, drift: 0 };

describe('ATEK303 WASM', () => {
  it('the TS param table matches the engine defaults, presets stay in range', async () => {
    const { m, h } = await engine();
    expect(m._atek303_get_num_params()).toBe(ATEK303_PARAMS.length);
    ATEK303_PARAMS.forEach((p, i) => expect(m._atek303_get_param(h, i), p.id).toBeCloseTo(p.def, 5));
    expect(ATEK303_PRESETS).toHaveLength(8);
    for (const preset of ATEK303_PRESETS) {
      for (const p of ATEK303_PARAMS) {
        expect(preset.config[p.id], `${preset.name} ${p.id}`).toBeGreaterThanOrEqual(p.lo);
        expect(preset.config[p.id], `${preset.name} ${p.id}`).toBeLessThanOrEqual(p.hi);
      }
    }
  });

  it('note-on sounds, note-off goes silent', async () => {
    const { m, h, run } = await engine();
    expect(rms(run(8))).toBe(0);
    m._atek303_note_on(h, 45, 90, -1);
    expect(m._atek303_get_tele(h, 2)).toBe(45);
    const dB = 20 * Math.log10(rms(run(94)));
    console.log(`[atek303] default sound, note 45 vel 90, first 0.25 s: ${dB.toFixed(2)} dBFS RMS`);
    expect(dB).toBeGreaterThan(-40);
    expect(dB).toBeLessThan(0);
    m._atek303_note_off(h, 45);
    run(750);
    expect(m._atek303_get_tele(h, 3)).toBe(0);
    expect(rms(run(8))).toBeLessThan(1e-4);
  });

  it('plays the right pitch: MIDI 69 = 440 Hz, MIDI 57 = 220 Hz', async () => {
    for (const [note, hz] of [[69, 440], [57, 220]] as const) {
      const { m, h, run } = await engine(BRIGHT);
      m._atek303_note_on(h, note, 90, -1);
      run(20);
      const f = pitchHz(run(32));
      expect(Math.abs(1200 * Math.log2(f / hz)), `note ${note} measured ${f.toFixed(1)} Hz`).toBeLessThan(10);
    }
  });

  it('accent (velocity >= 100) plays louder than a plain note', async () => {
    const level = async (vel: number) => {
      const { m, h, run } = await engine();
      m._atek303_note_on(h, 45, vel, 0);
      return rms(run(40));
    };
    expect(await level(127)).toBeGreaterThan((await level(90)) * 1.1);
  });

  it('an overlapping key slides and lands on the new key; the first key off keeps it sounding', async () => {
    const { m, h, run } = await engine(BRIGHT);
    m._atek303_note_on(h, 57, 90, -1);
    run(40);
    m._atek303_note_on(h, 69, 90, -1);
    m._atek303_note_off(h, 57);
    run(300);
    expect(m._atek303_get_tele(h, 3)).toBe(1);
    expect(Math.abs(1200 * Math.log2(pitchHz(run(32)) / 440))).toBeLessThan(10);
  });

  it('TD-3 modes: hammer lands at once, slide glides, retrigger restarts on the new key', async () => {
    const cents = (hz: number, ref: number) => Math.abs(1200 * Math.log2(hz / ref));
    const after = async (first: number, second: number, mode: number) => {
      const { m, h, run } = await engine(BRIGHT);
      m._atek303_note_on(h, first, 90, 0);
      run(40);
      m._atek303_note_on(h, second, 90, mode); // no note_off: a tracker slide row sends no release
      return pitchHz(run(8)); // first ~20 ms: the slide (tau 120 ms) is still on its way
    };
    const hammer = cents(await after(57, 69, 2), 440);
    expect(hammer).toBeLessThan(10);
    expect(cents(await after(57, 69, 1), 440)).toBeGreaterThan(hammer + 50);
    expect(cents(await after(57, 60, 0), 261.63)).toBeLessThan(10);
  });

  it('every preset sounds through the engine at a sane level', async () => {
    const levels: number[] = [];
    for (const preset of ATEK303_PRESETS) {
      const { m, h, run } = await engine(preset.config);
      m._atek303_note_on(h, 45, 90, -1);
      const dB = 20 * Math.log10(rms(run(94)));
      levels.push(dB);
      expect(dB, preset.name).toBeGreaterThan(-40);
      expect(dB, preset.name).toBeLessThan(0);
    }
    const sorted = [...levels].sort((a, b) => a - b);
    console.log(`[atek303] preset levels dBFS: ${ATEK303_PRESETS.map((p, i) => `${p.name} ${levels[i].toFixed(1)}`).join(', ')}; median ${((sorted[3] + sorted[4]) / 2).toFixed(2)}`);
  });
});
