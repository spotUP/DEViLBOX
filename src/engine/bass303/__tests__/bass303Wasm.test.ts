import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { DEFAULT_BASS303, BASS303_CONFIG_KEYS } from '../Bass303Synth';
import { BASS303_PRESETS, bass303FromUpstream } from '../bass303Presets';
import {
  Td3Articulation, td3Articulation, td3StepFlags, td3Velocity, TD3_FLAG_ACCENT, TD3_FLAG_HAMMER, TD3_FLAG_MUTE, TD3_FLAG_SLIDE,
} from '../../td3Step';

interface Bass303Module {
  _bass303_create(sr: number): number;
  _bass303_synth_process(h: number, l: number, r: number, n: number): void;
  _bass303_synth_note_on(h: number, note: number, vel: number, mode: number): void;
  _bass303_synth_get_retrigger_count(h: number): number;
  _bass303_synth_get_gate(h: number): number;
  _bass303_synth_note_off(h: number, note: number): void;
  _bass303_synth_set_param(h: number, i: number, v: number): void;
  _bass303_synth_get_param(h: number, i: number): number;
  _bass303_synth_get_num_params(): number;
  _bass303_synth_get_active_voices(h: number): number;
  _bass303_synth_set_pitch(h: number, mul: number): void;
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
    m._bass303_synth_note_on(h, 45, 100, 0);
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
      m._bass303_synth_note_on(h, note, 100, 0);
      render(m, h, l, r, 20);
      const f = pitchHz(render(m, h, l, r, 32));
      expect(Math.abs(1200 * Math.log2(f / hz)), `note ${note} measured ${f.toFixed(1)} Hz`).toBeLessThan(10);
    }
  });

  it('set_pitch bends the sounding note without a retrigger (tracker 1xx/2xx/3xx/4xy)', async () => {
    const m = await load();
    const l = m._malloc(512), r = m._malloc(512);
    const h = m._bass303_create(SR);
    m._bass303_synth_set_param(h, BASS303_CONFIG_KEYS.indexOf('ampDecay'), 1);
    m._bass303_synth_note_on(h, 57, 100, 0);
    render(m, h, l, r, 20);
    m._bass303_synth_set_pitch(h, 2);
    render(m, h, l, r, 10);
    const f = pitchHz(render(m, h, l, r, 32));
    expect(Math.abs(1200 * Math.log2(f / 440)), `bent measured ${f.toFixed(1)} Hz`).toBeLessThan(10);
    expect(m._bass303_synth_get_retrigger_count(h)).toBe(1);
  });

  it('a slide note glides without retriggering, and a stale release of the old note changes nothing', async () => {
    const m = await load();
    const h = m._bass303_create(SR);
    const l = m._malloc(512), r = m._malloc(512);
    m._bass303_synth_set_param(h, BASS303_CONFIG_KEYS.indexOf('ampDecay'), 1);
    m._bass303_synth_note_on(h, 57, 100, Td3Articulation.Retrigger);
    render(m, h, l, r, 40);
    m._bass303_synth_note_on(h, 69, 100, Td3Articulation.Slide);
    expect(m._bass303_synth_get_retrigger_count(h)).toBe(1);
    render(m, h, l, r, 60);
    expect(Math.abs(1200 * Math.log2(pitchHz(render(m, h, l, r, 32)) / 440))).toBeLessThan(10);
    m._bass303_synth_note_off(h, 57); // the note slid away from: no slide back, gate stays up
    expect(m._bass303_synth_get_gate(h)).toBe(1);
    render(m, h, l, r, 60);
    expect(Math.abs(1200 * Math.log2(pitchHz(render(m, h, l, r, 32)) / 440))).toBeLessThan(10);
  });

  // Owner report 2026-12-16: a loaded TD-3 pattern never retriggered once a slide row had played (the wrapper's
  // held-key stack kept the slid-from note, so every later note was legato) and the accent flag was ignored.
  it('replays a TD-3 step sequence: normal, accent, slide, hammer, mute, rest, normal', async () => {
    const m = await load();
    const h = m._bass303_create(SR);
    const l = m._malloc(512), r = m._malloc(512);
    // [midi note or 'rest', flag1, flag2]: rest = a note-off row (97), which the replayer turns into a release
    const steps: Array<[number | 'rest', number, number]> = [
      [45, 0, 0],                               // normal: retrigger
      [45, TD3_FLAG_ACCENT, TD3_FLAG_SLIDE],     // accent, and slides into the next row
      [52, 0, 0],                               // slid into: legato
      [57, TD3_FLAG_HAMMER, 0],                 // hammer: legato, no glide
      [50, TD3_FLAG_MUTE, 0],                   // mute: the replayer silences the channel, no attack
      ['rest', 0, 0],                           // rest: gate down
      [45, 0, 0],                               // normal after the rest: retrigger
    ];
    const retrigs: number[] = [], gates: number[] = [], pitches: number[] = [];
    let sounding = -1, previousSlide = false;
    for (const [note, f1, f2] of steps) {
      const flags = td3StepFlags(f1, f2);
      // As TrackerReplayer.processHybridRow: mute returns before the attack; a non-slide row releases the old note
      if (note === 'rest') {
        if (sounding >= 0) m._bass303_synth_note_off(h, sounding);
        sounding = -1; previousSlide = false;
      } else if (!flags.mute) {
        const slideActive = previousSlide && !flags.hammer;
        if (!slideActive && sounding >= 0) m._bass303_synth_note_off(h, sounding);
        m._bass303_synth_note_on(h, note, td3Velocity(1, flags.accent, 112), td3Articulation(slideActive, flags.hammer));
        sounding = note;
        previousSlide = flags.slide || flags.hammer;
      }
      retrigs.push(m._bass303_synth_get_retrigger_count(h));
      gates.push(m._bass303_synth_get_gate(h));
      pitches.push(pitchHz(render(m, h, l, r, 24)));
    }
    // A retrigger restarts the envelopes on every non-slide, non-hammer note: rows 0, 1 and 6
    expect(retrigs).toEqual([1, 2, 2, 2, 2, 2, 3]);
    expect(gates).toEqual([1, 1, 1, 1, 1, 0, 1]);
    // Hammer lands on its pitch at once (no glide): 57 = 220 Hz within the first 64 ms
    expect(Math.abs(1200 * Math.log2(pitches[3] / 220))).toBeLessThan(25);
  });

  it('maps the TD-3 accent flag across the engine accent threshold, as DB303 does', () => {
    expect(td3Velocity(1, false, 112)).toBe(111);
    expect(td3Velocity(1, true, 112)).toBe(127);
    expect(td3Velocity(0.5, true, 112)).toBe(127);
    expect(td3Velocity(0.5, false, 112)).toBe(63);
    expect(td3Velocity(1, false, 100)).toBe(99);
    expect(td3StepFlags(4, 2)).toEqual({ accent: false, slide: true, mute: false, hammer: true, tie: false });
  });
});
