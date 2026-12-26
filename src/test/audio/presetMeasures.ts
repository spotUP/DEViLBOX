/**
 * How preset sets are measured (level, peak, spectrum, loudness shape, distance) and the phrases of their listening
 * files. One copy for every preset test: softSynthPresetsDiffer.test.ts and the CZ-101 bank in cz101WorkletSounds.test.ts.
 */
import { writeFileSync } from 'node:fs';

export type Note = [note: string, start: number, length: number];

export const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / Math.max(1, s.length));
export const peak = (s: Float32Array) => s.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
export const dB = (v: number) => 20 * Math.log10(v + 1e-9);
/** Where the loudest 4096 samples start, and their level */
export const loudest = (s: Float32Array) => {
  let from = 0;
  let level = 0;
  for (let i = 0; i + 4096 <= s.length; i += 1024) {
    const here = rms(s.subarray(i, i + 4096));
    if (here > level) { level = here; from = i; }
  }
  return { from, level };
};
export const unit = (v: number[]) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };
export const distance = (a: number[], b: number[]) => Math.hypot(...a.map((x, i) => x - b[i]));
/** Loudness in 40 steps over the render */
export const envelope = (s: Float32Array) => {
  const step = Math.floor(s.length / 40);
  return unit(Array.from({ length: 40 }, (_, i) => rms(s.subarray(i * step, (i + 1) * step))));
};
/** Level at the partials of C-2 upwards (so a sub octave and a detuned unison both show), over the loudest 4096 samples */
export const spectrum = (s: Float32Array, rate: number) => {
  const { from } = loudest(s);
  const base = 261.6256 / 4;
  return unit(Array.from({ length: 96 }, (_, k) => {
    let re = 0;
    let im = 0;
    for (let i = 0; i < 4096; i++) {
      const phase = 2 * Math.PI * base * (k + 1) * i / rate;
      const w = (s[from + i] ?? 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / 4096));
      re += w * Math.cos(phase);
      im += w * Math.sin(phase);
    }
    return Math.hypot(re, im);
  }));
};

/** Two sounds this far apart in spectrum or envelope (0 = the same, 1.41 = nothing in common): the Apple chip's bar */
export const APART = 0.3;

/** A phrase that suits the kind of sound, for the listening file */
export const PHRASES: Record<string, Note[]> = {
  Bass: [['C2', 0, 0.35], ['C2', 0.5, 0.2], ['G2', 0.75, 0.2], ['C3', 1, 0.35], ['A#1', 1.5, 0.4], ['C2', 2, 0.9]],
  Lead: [['C4', 0, 0.3], ['D#4', 0.375, 0.3], ['G4', 0.75, 0.3], ['C5', 1.125, 0.5], ['A#4', 1.75, 0.2], ['G4', 2, 0.9]],
  Pad: [['C3', 0, 2.6], ['G3', 0, 2.6], ['D#4', 0, 2.6], ['A#4', 0.6, 2]],
  Strings: [['C3', 0, 1.3], ['D#4', 0, 1.3], ['G4', 0, 1.3], ['G#2', 1.4, 1.4], ['C4', 1.4, 1.4], ['D#4', 1.4, 1.4]],
  Keys: [['C3', 0, 0.9], ['D#4', 0, 0.4], ['G4', 0, 0.4], ['D#4', 0.5, 0.4], ['G4', 0.5, 0.4], ['F3', 1, 0.9], ['C4', 1, 0.4], ['F4', 1, 0.4], ['G#4', 1.5, 1], ['C5', 1.5, 1]],
  Pluck: [['C4', 0, 0.15], ['D#4', 0.25, 0.15], ['G4', 0.5, 0.15], ['C5', 0.75, 0.15], ['G4', 1, 0.15], ['D#4', 1.25, 0.15], ['C4', 1.5, 0.15], ['C5', 1.75, 0.8]],
  Effects: [['C4', 0, 2.4]],
};
export const PHRASE_SECONDS = 4;

export function writeWav(path: string, samples: Float32Array, rate: number): void {
  const data = Buffer.alloc(44 + samples.length * 2);
  data.write('RIFF', 0); data.writeUInt32LE(36 + samples.length * 2, 4); data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22); data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34); data.write('data', 36);
  data.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  writeFileSync(path, data);
}

