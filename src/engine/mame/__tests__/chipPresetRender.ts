/**
 * One chip synth played through its real worklet and shipped WASM, for the preset tests: the keys are held for a
 * second and heard one more second after the key-off. The path is the product's own: applyChipParameters on the
 * synth class, whose messages go to the worklet.
 */
import { vi } from 'vitest';
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { applyChipParameters } from '@engine/registry/sdk/mame';
import type { InstrumentConfig } from '@typedefs/instrument';

export const RATE = 48000;
const clock = globalThis as unknown as { __workletClock: number };

type ChipSynth = Parameters<typeof applyChipParameters>[0] & {
  triggerAttack(note: string, time: number, velocity: number): void;
  releaseNote(note: string, time: number): void;
  setParam(key: string, value: number): void;
};
export interface Chip { synthType: string; stem: string; make: () => unknown }

export function mockChipStart(): void {
  vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});
}

export interface Note { key: string; on: number; off: number }

/** A knob turned `at` seconds */
export interface Turn { knob: string; value: number; at: number }

/** Notes with their key-down and key-up times in seconds, heard for `seconds` */
export async function renderNotes(chip: Chip, parameters: Record<string, unknown>, notes: Note[], seconds: number, turns: Turn[] = []): Promise<{ left: Float32Array; right: Float32Array }> {
  clock.__workletClock = 0;
  const { proc, send } = await startWorklet('mame', chip.stem, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'), chip.stem, true);
  const synth = Object.assign(chip.make() as object, {
    _isReady: true, romLoaded: true, workletNode: { port: { postMessage: (m: unknown) => { void send(m); } } },
  }) as unknown as ChipSynth;
  applyChipParameters(synth, { id: 1, name: 'x', type: 'synth', synthType: chip.synthType, volume: 0, pan: 0, effects: [], parameters } as unknown as InstrumentConfig);
  const block = (at: number) => Math.round(at * RATE / 128);
  const left = new Float32Array(block(seconds) * 128);
  const right = new Float32Array(left.length);
  for (let b = 0; b * 128 < left.length; b++) {
    for (const note of notes) {
      if (block(note.off) === b) synth.releaseNote(note.key, clock.__workletClock);
      if (block(note.on) === b) synth.triggerAttack(note.key, clock.__workletClock, 1);
    }
    for (const turn of turns) {
      if (block(turn.at) !== b) continue;
      // '_program' is a preset picked on the panel: it reaches the living chip as a program, not as a knob
      if (turn.knob === '_program') synth.loadPreset?.(turn.value);
      else synth.setParam(turn.knob, turn.value);
    }
    const out = stereoOutputs(1);
    proc.process([], out);
    left.set(out[0][0], b * 128);
    right.set(out[0][1], b * 128);
    clock.__workletClock += 128 / RATE;
  }
  return { left, right };
}

/** Keys held together for `held` seconds, heard `tail` seconds longer */
export const renderChip = (chip: Chip, parameters: Record<string, unknown>, keys = ['C-4'], held = 1, tail = 1): Promise<{ left: Float32Array; right: Float32Array }> =>
  renderNotes(chip, parameters, keys.map((key) => ({ key, on: 0, off: held })), held + tail);

export const rms = (s: Float32Array): number => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / Math.max(1, s.length));
export const peak = (s: Float32Array): number => s.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
/** Level around the middle: a chip resting at a constant voltage is silent, whatever its rms says */
const heardLevel = (s: Float32Array): number => {
  const middle = s.reduce((sum, v) => sum + v, 0) / Math.max(1, s.length);
  return Math.sqrt(s.reduce((sum, v) => sum + (v - middle) ** 2, 0) / Math.max(1, s.length));
};
/** Level of the loudest 4096 samples */
export const loudest = (s: Float32Array): number => {
  let level = 0;
  for (let i = 0; i + 4096 <= s.length; i += 1024) level = Math.max(level, heardLevel(s.subarray(i, i + 4096)));
  return level;
};
const unit = (v: number[]) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };
export const distance = (a: number[], b: number[]): number => Math.hypot(...a.map((x, i) => x - b[i]));
/** Loudness in 40 steps over the sound */
export const envelope = (s: Float32Array): number[] => {
  const step = Math.floor(s.length / 40);
  return unit(Array.from({ length: 40 }, (_, i) => heardLevel(s.subarray(i * step, (i + 1) * step))));
};
/** Level at 96 partials of C-2 (65.4 Hz), over the loudest 4096 samples */
export const spectrum = (s: Float32Array): number[] => {
  let from = 0;
  let top = -1;
  for (let i = 0; i + 4096 <= s.length; i += 1024) {
    const level = heardLevel(s.subarray(i, i + 4096));
    if (level > top) { top = level; from = i; }
  }
  const base = 261.6256 / 4;
  return unit(Array.from({ length: 96 }, (_, k) => {
    let re = 0;
    let im = 0;
    for (let i = 0; i < 4096; i++) {
      const phase = 2 * Math.PI * base * (k + 1) * i / RATE;
      const w = s[from + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / 4096));
      re += w * Math.cos(phase);
      im += w * Math.sin(phase);
    }
    return Math.hypot(re, im);
  }));
};
const COS = Float64Array.from({ length: 4096 }, (_, i) => Math.cos(2 * Math.PI * i / 4096));
/**
 * Level at every frequency from 23 Hz to 6.3 kHz, 11.7 Hz apart, averaged over the whole sound. The partials of C-2
 * miss what lies between them: the sidebands a vibrato makes, and the lines 31 Hz apart of a divided-down noise.
 */
export const fullSpectrum = (s: Float32Array): number[] => {
  const sum = new Array<number>(535).fill(0);
  for (let from = 0; from + 4096 <= s.length; from += 2048) {
    const middle = s.subarray(from, from + 4096).reduce((total, v) => total + v, 0) / 4096;
    const w = Float64Array.from({ length: 4096 }, (_, i) => (s[from + i] - middle) * (0.5 - 0.5 * COS[i]));
    for (let k = 0; k < sum.length; k++) {
      let re = 0;
      let im = 0;
      for (let i = 0; i < 4096; i++) {
        const phase = (k + 2) * i;
        re += w[i] * COS[phase & 4095];
        im += w[i] * COS[(phase + 3072) & 4095];
      }
      sum[k] += Math.hypot(re, im);
    }
  }
  return unit(sum);
};
/** How far two sounds are apart: the largest of the spectrum and envelope distances (0 = the same, 1.41 = nothing in common) */
export const apart = (a: Float32Array, b: Float32Array): number =>
  Math.max(distance(spectrum(a), spectrum(b)), distance(fullSpectrum(a), fullSpectrum(b)), distance(envelope(a), envelope(b)));
/** Share of the energy on the partials of a key that is `octaves` above C-2: 1 for a tone on the key, about 1 / 2^octaves for noise, half or less for a tone an octave low */
export const onTheKey = (s: Float32Array, octaves = 2): number => {
  const parts = spectrum(s);
  return parts.reduce((sum, v, k) => sum + ((k + 1) % (1 << octaves) === 0 ? v * v : 0), 0);
};
/** Pitch of a steady tone from its upward zero crossings between 0.1 and 0.9 seconds */
export const crossingsPerSecond = (s: Float32Array): number =>
  s.subarray(4800, 43200).reduce((n, v, i, a) => n + (i > 0 && a[i - 1] < 0 && v >= 0 ? 1 : 0), 0) / 0.8;
