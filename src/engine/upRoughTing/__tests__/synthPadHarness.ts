/** One synth pad on the real worklet and wasm, and what to measure of it. The test mocks `@/utils/audio-context`, which the synth module loads. */
import { startWorklet } from '../../__tests__/workletHarness';
import { upRoughTingValues } from '../UpRoughTingSynth';
import { UP_ROUGH_TING_FIRST_NOTE, type UpRoughTingConfig } from '../upRoughTingParams';

const RATE = 48000;
/** Preset 11, the plain voice, on pad 0. */
export const plain = (synth: Record<string, number>, pad: Record<string, number> = {}): UpRoughTingConfig =>
  ({ pad: { 0: { source: 1, synthPreset: 11, ...pad } }, synth: { 10: synth } });

export async function start(config: UpRoughTingConfig) {
  const { proc, send } = await startWorklet('up-rough-ting', 'UpRoughTing');
  await send({ type: 'set', values: upRoughTingValues(config) });
  const note = UP_ROUGH_TING_FIRST_NOTE;
  return {
    set: (c: UpRoughTingConfig) => send({ type: 'set', values: upRoughTingValues(c) }),
    clear: () => send({ type: 'sounds', sounds: [] }),
    on: (pitch: number, id = pitch) => send({ type: 'noteOn', note, pitch, key: pitch, id, single: true, velocity: 127 }),
    play: (seconds: number): number[] => {
      const heard: number[] = [];
      for (let i = 0; i < (seconds * RATE) / 128; i++) {
        const out = [new Float32Array(128), new Float32Array(128)];
        proc.process([], [out]);
        heard.push(...out[0]);
      }
      return heard;
    },
  };
}

/** Level of the harmonics 1 to n of a tone, in dB against the loudest. */
export function harmonics(x: number[], hz: number, n: number): number[] {
  const at = (f: number): number => {
    let re = 0, im = 0;
    x.forEach((v, i) => { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / x.length), a = (2 * Math.PI * f * i) / RATE; re += w * v * Math.cos(a); im += w * v * Math.sin(a); });
    return Math.hypot(re, im);
  };
  const levels = Array.from({ length: n }, (_, i) => at(hz * (i + 1))), top = Math.max(...levels);
  return levels.map((v) => 20 * Math.log10(v / top));
}
/** The pitch in MIDI notes, from the time of the rising zero crossings. */
export function midi(x: number[]): number {
  const up: number[] = [];
  for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) up.push(i - x[i] / (x[i] - x[i - 1]));
  return 69 + 12 * Math.log2(((up.length - 1) * RATE) / (up[up.length - 1] - up[0]) / 440);
}
export const C4 = 261.626;
