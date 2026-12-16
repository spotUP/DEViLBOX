import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { DEFAULT_BASS303, BASS303_CONFIG_KEYS } from '../Bass303Synth';
import { BASS303_PRESETS, bass303FromUpstream } from '../bass303Presets';

interface Bass303Module {
  _bass303_create(sr: number): number;
  _bass303_synth_process(h: number, l: number, r: number, n: number): void;
  _bass303_synth_note_on(h: number, note: number, vel: number): void;
  _bass303_synth_note_off(h: number, note: number): void;
  _bass303_synth_set_param(h: number, i: number, v: number): void;
  _bass303_synth_get_param(h: number, i: number): number;
  _bass303_synth_get_num_params(): number;
  _bass303_synth_get_active_voices(h: number): number;
  _malloc(n: number): number;
  HEAPF32: Float32Array;
}

const dir = resolve(__dirname, '../../../../public/bass303');
const SR = 48000;

async function load(): Promise<Bass303Module> {
  const factory = new Function(`${readFileSync(resolve(dir, 'Bass303.js'), 'utf8')}\nreturn createBass303;`)() as
    (cfg: { wasmBinary: Uint8Array }) => Promise<Bass303Module>;
  return factory({ wasmBinary: readFileSync(resolve(dir, 'Bass303.wasm')) });
}

/** Left channel of `blocks` 128-frame blocks (the engine is mono, R = L) */
function render(m: Bass303Module, h: number, l: number, r: number, blocks: number): Float32Array {
  const out = new Float32Array(blocks * 128);
  for (let b = 0; b < blocks; b++) {
    m._bass303_synth_process(h, l, r, 128);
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

describe('Bass303 WASM', () => {
  it('defaults match the engine and presets are in range', async () => {
    const m = await load();
    const h = m._bass303_create(SR);
    expect(m._bass303_synth_get_num_params()).toBe(BASS303_CONFIG_KEYS.length);
    BASS303_CONFIG_KEYS.forEach((k, i) => expect(m._bass303_synth_get_param(h, i), k).toBeCloseTo(DEFAULT_BASS303[k], 5));
    expect(BASS303_PRESETS).toHaveLength(8);
    for (const p of BASS303_PRESETS) {
      const c = bass303FromUpstream(p);
      for (const k of BASS303_CONFIG_KEYS) expect(c[k], `${p.name} ${k}`).toBeLessThanOrEqual(1);
    }
  });

  it('note-on sounds at a level near the other synths, note-off goes silent', async () => {
    const m = await load();
    const h = m._bass303_create(SR);
    const l = m._malloc(512), r = m._malloc(512);
    expect(rms(render(m, h, l, r, 8))).toBe(0);
    m._bass303_synth_note_on(h, 45, 100);
    expect(m._bass303_synth_get_active_voices(h)).toBe(1);
    const dB = 20 * Math.log10(rms(render(m, h, l, r, 94))); // first 0.25 s
    expect(dB).toBeGreaterThan(-30);
    expect(dB).toBeLessThan(-3);
    m._bass303_synth_note_off(h, 45);
    render(m, h, l, r, 1500);
    expect(m._bass303_synth_get_active_voices(h)).toBe(0);
    expect(rms(render(m, h, l, r, 8))).toBeLessThan(1e-4);
  });

  it('plays the right pitch: MIDI 69 = 440 Hz, MIDI 57 = 220 Hz', async () => {
    const m = await load();
    const l = m._malloc(512), r = m._malloc(512);
    for (const [note, hz] of [[69, 440], [57, 220]] as const) {
      const h = m._bass303_create(SR);
      m._bass303_synth_set_param(h, BASS303_CONFIG_KEYS.indexOf('ampDecay'), 1); // hold the note
      m._bass303_synth_note_on(h, note, 100);
      render(m, h, l, r, 20);
      const f = pitchHz(render(m, h, l, r, 32));
      expect(Math.abs(1200 * Math.log2(f / hz)), `note ${note} measured ${f.toFixed(1)} Hz`).toBeLessThan(10);
    }
  });

  it('a legato key slides instead of retriggering, and the pitch lands on the new key', async () => {
    const m = await load();
    const h = m._bass303_create(SR);
    const l = m._malloc(512), r = m._malloc(512);
    m._bass303_synth_set_param(h, BASS303_CONFIG_KEYS.indexOf('ampDecay'), 1);
    m._bass303_synth_note_on(h, 57, 100);
    render(m, h, l, r, 40);
    m._bass303_synth_note_on(h, 69, 100);
    render(m, h, l, r, 60);
    const f = pitchHz(render(m, h, l, r, 32));
    expect(Math.abs(1200 * Math.log2(f / 440))).toBeLessThan(10);
    m._bass303_synth_note_off(h, 69); // back to the held key
    render(m, h, l, r, 60);
    expect(Math.abs(1200 * Math.log2(pitchHz(render(m, h, l, r, 32)) / 220))).toBeLessThan(10);
  });
});
