import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { DEFAULT_DFD_ACID, DFD_ACID_PARAMS, DFD_ACID_LIVE_PARAMS, dfdAcidParamIndex } from '../dfdAcidParams';
import { DFD_ACID_PRESETS, dfdAcidFromPreset } from '../dfdAcidPresets';

interface DfdAcidModule {
  _dfd_acid_create(sr: number): number;
  _dfd_acid_process(h: number, l: number, r: number, n: number): void;
  /** hammer 1: legato without glide */
  _dfd_acid_note_on(h: number, note: number, vel: number, hammer?: number): void;
  _dfd_acid_note_off(h: number, note: number): void;
  _dfd_acid_set_param(h: number, i: number, v: number): void;
  _dfd_acid_get_param(h: number, i: number): number;
  _dfd_acid_get_num_params(): number;
  _dfd_acid_get_active_voices(h: number): number;
  _dfd_acid_set_pitch(h: number, mul: number): void;
  _malloc(n: number): number;
  HEAPF32: Float32Array;
}

const dir = resolve(__dirname, '../../../../public/dfd-acid');
const SR = 48000;

async function load(): Promise<DfdAcidModule> {
  const factory = new Function(`${readFileSync(resolve(dir, 'DfdAcid.js'), 'utf8')}\nreturn createDfdAcid;`)() as
    (cfg: { wasmBinary: Uint8Array }) => Promise<DfdAcidModule>;
  return factory({ wasmBinary: readFileSync(resolve(dir, 'DfdAcid.wasm')) });
}

/** Left channel of `blocks` 128-frame blocks */
function render(m: DfdAcidModule, h: number, l: number, r: number, blocks: number): Float32Array {
  const out = new Float32Array(blocks * 128);
  for (let b = 0; b < blocks; b++) {
    m._dfd_acid_process(h, l, r, 128);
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

describe('DFD Acid WASM', () => {
  it('the TS param table matches the engine defaults, presets stay in range', async () => {
    const m = await load();
    const h = m._dfd_acid_create(SR);
    expect(m._dfd_acid_get_num_params()).toBe(DFD_ACID_PARAMS.length);
    DFD_ACID_PARAMS.forEach((p, i) => expect(m._dfd_acid_get_param(h, i), p.id).toBeCloseTo(p.def, 4));
    expect(DFD_ACID_PRESETS).toHaveLength(21);
    for (const preset of DFD_ACID_PRESETS) {
      const c = dfdAcidFromPreset(preset);
      for (const p of DFD_ACID_LIVE_PARAMS) {
        expect(c[p.id], `${preset.name} ${p.id}`).toBeGreaterThanOrEqual(p.lo);
        expect(c[p.id], `${preset.name} ${p.id}`).toBeLessThanOrEqual(p.hi);
      }
    }
  });

  it('note-on sounds at a level near the other synths, note-off goes silent', async () => {
    const m = await load();
    const h = m._dfd_acid_create(SR);
    const l = m._malloc(512), r = m._malloc(512);
    expect(rms(render(m, h, l, r, 8))).toBe(0);
    m._dfd_acid_note_on(h, 45, 100);
    expect(m._dfd_acid_get_active_voices(h)).toBe(1);
    const dB = 20 * Math.log10(rms(render(m, h, l, r, 94))); // first 0.25 s
    console.log(`[dfd-acid] default sound, note 45 vel 100, first 0.25 s: ${dB.toFixed(2)} dBFS RMS`);
    expect(dB).toBeGreaterThan(-30);
    expect(dB).toBeLessThan(-3);
    m._dfd_acid_note_off(h, 45);
    render(m, h, l, r, 2250); // 6 s: the amp release plus the default delay tail (feedback 0.38)
    expect(m._dfd_acid_get_active_voices(h)).toBe(0);
    expect(rms(render(m, h, l, r, 8))).toBeLessThan(1e-4);
  });

  it('plays the right pitch: MIDI 69 = 440 Hz, MIDI 57 = 220 Hz', async () => {
    const m = await load();
    const l = m._malloc(512), r = m._malloc(512);
    for (const [note, hz] of [[69, 440], [57, 220]] as const) {
      const h = m._dfd_acid_create(SR);
      for (const id of ['dly_on', 'comp_on', 'sub']) m._dfd_acid_set_param(h, dfdAcidParamIndex(id), 0); // dry voice
      m._dfd_acid_set_param(h, dfdAcidParamIndex('cutoff'), 3000);
      m._dfd_acid_note_on(h, note, 100);
      render(m, h, l, r, 20);
      const f = pitchHz(render(m, h, l, r, 32));
      expect(Math.abs(1200 * Math.log2(f / hz)), `note ${note} measured ${f.toFixed(1)} Hz`).toBeLessThan(10);
    }
  });

  it('set_pitch bends the sounding note without a new note (tracker 1xx/2xx/3xx/4xy)', async () => {
    const m = await load();
    const h = m._dfd_acid_create(SR);
    const l = m._malloc(512), r = m._malloc(512);
    for (const id of ['dly_on', 'comp_on', 'sub']) m._dfd_acid_set_param(h, dfdAcidParamIndex(id), 0);
    m._dfd_acid_set_param(h, dfdAcidParamIndex('cutoff'), 3000);
    m._dfd_acid_note_on(h, 57, 100);
    render(m, h, l, r, 20);
    m._dfd_acid_set_pitch(h, 2);
    render(m, h, l, r, 10);
    expect(m._dfd_acid_get_active_voices(h)).toBe(1);
    const f = pitchHz(render(m, h, l, r, 32));
    expect(Math.abs(1200 * Math.log2(f / 440)), `bent measured ${f.toFixed(1)} Hz`).toBeLessThan(10);
  });

  it('a legato key slides instead of retriggering and lands on the new key', async () => {
    const m = await load();
    const h = m._dfd_acid_create(SR);
    const l = m._malloc(512), r = m._malloc(512);
    for (const id of ['dly_on', 'comp_on', 'sub']) m._dfd_acid_set_param(h, dfdAcidParamIndex(id), 0);
    m._dfd_acid_set_param(h, dfdAcidParamIndex('cutoff'), 3000);
    m._dfd_acid_note_on(h, 57, 100);
    render(m, h, l, r, 40);
    m._dfd_acid_note_on(h, 69, 100);
    render(m, h, l, r, 60);
    expect(Math.abs(1200 * Math.log2(pitchHz(render(m, h, l, r, 32)) / 440))).toBeLessThan(10);
  });

  it('hammer stays legato and lands at once; a plain legato note still glides', async () => {
    const m = await load();
    const l = m._malloc(512), r = m._malloc(512);
    const cents = (hz: number, ref: number) => Math.abs(1200 * Math.log2(hz / ref));
    const after = (hammer: number) => {
      const h = m._dfd_acid_create(SR);
      for (const id of ['dly_on', 'comp_on', 'sub']) m._dfd_acid_set_param(h, dfdAcidParamIndex(id), 0);
      m._dfd_acid_set_param(h, dfdAcidParamIndex('cutoff'), 3000);
      m._dfd_acid_set_param(h, dfdAcidParamIndex('glide'), 0.2); // long slide: a glide is still far off after 10 ms
      m._dfd_acid_note_on(h, 57, 100, 0);
      render(m, h, l, r, 40);
      const before = rms(render(m, h, l, r, 4));
      m._dfd_acid_note_on(h, 69, 100, hammer); // gate still up: legato
      const head = render(m, h, l, r, 4); // first ~10 ms
      return { hz: pitchHz(head), before, head: rms(head) };
    };
    const hammer = after(1), slide = after(0);
    expect(cents(hammer.hz, 440)).toBeLessThan(10);
    expect(cents(slide.hz, 440)).toBeGreaterThan(cents(hammer.hz, 440) + 50);
    // no new attack: a retrigger drops the VCA to a quarter, legato keeps the level
    expect(hammer.head).toBeGreaterThan(hammer.before * 0.5);
  });

  it('every preset sounds through the engine at a sane level', async () => {
    const m = await load();
    const l = m._malloc(512), r = m._malloc(512);
    const levels: string[] = [];
    for (const preset of DFD_ACID_PRESETS) {
      const h = m._dfd_acid_create(SR);
      const c = dfdAcidFromPreset(preset);
      for (const [k, v] of Object.entries(c)) m._dfd_acid_set_param(h, dfdAcidParamIndex(k), v);
      m._dfd_acid_note_on(h, 45, 100);
      const dB = 20 * Math.log10(rms(render(m, h, l, r, 94)));
      levels.push(`${preset.name} ${dB.toFixed(1)}`);
      expect(dB, preset.name).toBeGreaterThan(-36);
      expect(dB, preset.name).toBeLessThan(0);
    }
    console.log(`[dfd-acid] preset levels dBFS: ${levels.join(', ')}`);
    expect(DEFAULT_DFD_ACID.volume).toBe(-6);
  });
});
