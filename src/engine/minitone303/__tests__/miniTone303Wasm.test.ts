import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { MINITONE303_PARAMS, miniTone303ParamIndex } from '../miniTone303Params';
import { MINITONE303_PRESETS } from '../miniTone303Presets';

interface MiniTone303Module {
  _minitone303_create(sr: number): number;
  _minitone303_process(h: number, l: number, r: number, n: number): void;
  /** mode: -1 keyboard (Legato Slide param), 0 TD-3 retrigger, 1 slide, 2 hammer */
  _minitone303_note_on(h: number, note: number, vel: number, mode: number): void;
  _minitone303_note_off(h: number, note: number): void;
  _minitone303_set_param(h: number, i: number, v: number): void;
  _minitone303_get_param(h: number, i: number): number;
  _minitone303_get_num_params(): number;
  _minitone303_get_active_voices(h: number): number;
  _minitone303_set_pitch(h: number, mul: number): void;
  _malloc(n: number): number;
  HEAPF32: Float32Array;
}

const dir = resolve(__dirname, '../../../../public/minitone303');
const SR = 48000;

async function load(): Promise<MiniTone303Module> {
  const factory = new Function(`${readFileSync(resolve(dir, 'MiniTone303.js'), 'utf8')}\nreturn createMiniTone303;`)() as
    (cfg: { wasmBinary: Uint8Array }) => Promise<MiniTone303Module>;
  return factory({ wasmBinary: readFileSync(resolve(dir, 'MiniTone303.wasm')) });
}

/** Left channel of `blocks` 128-frame blocks */
function render(m: MiniTone303Module, h: number, l: number, r: number, blocks: number): Float32Array {
  const out = new Float32Array(blocks * 128);
  for (let b = 0; b < blocks; b++) {
    m._minitone303_process(h, l, r, 128);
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

function bright(m: MiniTone303Module, h: number): void {
  m._minitone303_set_param(h, miniTone303ParamIndex('cutoff'), 110);
  m._minitone303_set_param(h, miniTone303ParamIndex('resonance'), 0);
  m._minitone303_set_param(h, miniTone303ParamIndex('envMod'), 0);
}

describe('Mini-Tone 303 WASM', () => {
  it('the TS param table matches the engine defaults, presets stay in range', async () => {
    const m = await load();
    const h = m._minitone303_create(SR);
    expect(m._minitone303_get_num_params()).toBe(MINITONE303_PARAMS.length);
    MINITONE303_PARAMS.forEach((p, i) => expect(m._minitone303_get_param(h, i), p.id).toBe(p.def));
    expect(MINITONE303_PRESETS).toHaveLength(8);
    for (const preset of MINITONE303_PRESETS) {
      for (const p of MINITONE303_PARAMS) {
        expect(preset.config[p.id], `${preset.name} ${p.id}`).toBeGreaterThanOrEqual(p.lo);
        expect(preset.config[p.id], `${preset.name} ${p.id}`).toBeLessThanOrEqual(p.hi);
      }
    }
  });

  it('note-on sounds, note-off goes silent', async () => {
    const m = await load();
    const h = m._minitone303_create(SR);
    const l = m._malloc(512), r = m._malloc(512);
    expect(rms(render(m, h, l, r, 8))).toBe(0);
    m._minitone303_note_on(h, 45, 100, -1);
    expect(m._minitone303_get_active_voices(h)).toBe(1);
    const dB = 20 * Math.log10(rms(render(m, h, l, r, 94)));
    console.log(`[minitone303] default sound, note 45 vel 100, first 0.25 s: ${dB.toFixed(2)} dBFS RMS`);
    expect(dB).toBeGreaterThan(-40);
    expect(dB).toBeLessThan(0);
    m._minitone303_note_off(h, 45);
    render(m, h, l, r, 750);
    expect(m._minitone303_get_active_voices(h)).toBe(0);
    expect(rms(render(m, h, l, r, 8))).toBeLessThan(1e-4);
  });

  it('plays the right pitch: MIDI 69 = 440 Hz, MIDI 57 = 220 Hz', async () => {
    const m = await load();
    const l = m._malloc(512), r = m._malloc(512);
    for (const [note, hz] of [[69, 440], [57, 220]] as const) {
      const h = m._minitone303_create(SR);
      bright(m, h);
      m._minitone303_note_on(h, note, 100, -1);
      render(m, h, l, r, 20);
      const f = pitchHz(render(m, h, l, r, 32));
      expect(Math.abs(1200 * Math.log2(f / hz)), `note ${note} measured ${f.toFixed(1)} Hz`).toBeLessThan(10);
    }
  });

  it('set_pitch bends the sounding note without a new note (tracker 1xx/2xx/3xx/4xy)', async () => {
    const m = await load();
    const h = m._minitone303_create(SR);
    const l = m._malloc(512), r = m._malloc(512);
    bright(m, h);
    m._minitone303_note_on(h, 57, 100, -1);
    render(m, h, l, r, 20);
    m._minitone303_set_pitch(h, 2);
    render(m, h, l, r, 10);
    expect(m._minitone303_get_active_voices(h)).toBe(1);
    const f = pitchHz(render(m, h, l, r, 32));
    expect(Math.abs(1200 * Math.log2(f / 440)), `bent measured ${f.toFixed(1)} Hz`).toBeLessThan(10);
  });

  it('an overlapping key slides and lands on the new key; the first key off keeps it sounding', async () => {
    const m = await load();
    const h = m._minitone303_create(SR);
    const l = m._malloc(512), r = m._malloc(512);
    bright(m, h);
    m._minitone303_note_on(h, 57, 100, -1);
    render(m, h, l, r, 40);
    m._minitone303_note_on(h, 69, 100, -1);
    m._minitone303_note_off(h, 57);
    render(m, h, l, r, 60);
    expect(Math.abs(1200 * Math.log2(pitchHz(render(m, h, l, r, 32)) / 440))).toBeLessThan(10);
  });

  it('TD-3 modes: hammer lands at once, slide glides, retrigger ignores stale held keys', async () => {
    const m = await load();
    const l = m._malloc(512), r = m._malloc(512);
    const cents = (hz: number, ref: number) => Math.abs(1200 * Math.log2(hz / ref));
    const after = (first: number, second: number, mode: number) => {
      const h = m._minitone303_create(SR);
      bright(m, h);
      m._minitone303_note_on(h, first, 100, 0);
      render(m, h, l, r, 40);
      m._minitone303_note_on(h, second, 100, mode); // no note_off: a tracker slide row sends no release
      return pitchHz(render(m, h, l, r, 4)); // first ~10 ms: the glide is still on its way
    };
    const hammer = cents(after(57, 69, 2), 440);
    expect(hammer).toBeLessThan(5);
    expect(cents(after(57, 69, 1), 440)).toBeGreaterThan(hammer + 8); // default glide is short: lands in ~10 ms
    expect(cents(after(57, 60, 0), 261.63)).toBeLessThan(10);
  });

  it('every preset sounds through the engine at a sane level', async () => {
    const m = await load();
    const l = m._malloc(512), r = m._malloc(512);
    const levels: number[] = [];
    for (const preset of MINITONE303_PRESETS) {
      const h = m._minitone303_create(SR);
      for (const [k, v] of Object.entries(preset.config)) m._minitone303_set_param(h, miniTone303ParamIndex(k), v);
      m._minitone303_note_on(h, 45, 100, -1);
      const dB = 20 * Math.log10(rms(render(m, h, l, r, 94)));
      levels.push(dB);
      expect(dB, preset.name).toBeGreaterThan(-40);
      expect(dB, preset.name).toBeLessThan(0);
    }
    const sorted = [...levels].sort((a, b) => a - b);
    console.log(`[minitone303] preset levels dBFS: ${MINITONE303_PRESETS.map((p, i) => `${p.name} ${levels[i].toFixed(1)}`).join(', ')}; median ${((sorted[3] + sorted[4]) / 2).toFixed(2)}`);
  });
});
