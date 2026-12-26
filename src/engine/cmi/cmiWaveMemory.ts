/**
 * cmiWaveMemory: the Fairlight wave memory as an instrument stores it, and the Page 6 operations on it.
 *
 * A drawn, harmonic-built or loaded wave is kept in `instrument.parameters` as text, so it is saved with the song:
 * `wave_ram` (the bytes, base64), `harmonics` (32 levels, two hex digits each) and the number `loop_start`.
 * The engine plays it while `wave_select` is 8 (Wave RAM). Pure functions, no engine and no React.
 */
import { NUM_HARMONICS, WAVE_SAMPLES } from './cmi-dsp-utils';

export const CMI_WAVE_RAM_PARAM = 'wave_ram';
export const CMI_HARMONICS_PARAM = 'harmonics';
export const CMI_LOOP_START_PARAM = 'loop_start';
/** wave_select of the wave memory itself */
export const CMI_WAVE_RAM_SELECT = 8;
export const CMI_WAVE_RAM_BYTES = 16384;
/** One segment of the wave memory, as Pages 4, 6 and D count it */
export const CMI_SEGMENT_BYTES = WAVE_SAMPLES;

export function cmiWaveToText(bytes: Uint8Array): string {
  let binary = '';
  const end = Math.min(bytes.length, CMI_WAVE_RAM_BYTES);
  for (let i = 0; i < end; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

/** Null for text that is no wave (empty, or damaged in a hand-edited song file). */
export function cmiWaveFromText(text: unknown): Uint8Array | null {
  if (typeof text !== 'string' || !text) return null;
  try {
    const binary = atob(text);
    const bytes = new Uint8Array(Math.min(binary.length, CMI_WAVE_RAM_BYTES));
    for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.length ? bytes : null;
  } catch { return null; }
}

export const cmiHarmonicsToText = (levels: readonly number[]): string =>
  Array.from({ length: NUM_HARMONICS }, (_, i) => Math.round(Math.max(0, Math.min(1, levels[i] ?? 0)) * 255).toString(16).padStart(2, '0')).join('');

export function cmiHarmonicsFromText(text: unknown): number[] | null {
  if (typeof text !== 'string' || !/^[0-9a-f]+$/i.test(text) || text.length !== NUM_HARMONICS * 2) return null;
  return Array.from({ length: NUM_HARMONICS }, (_, i) => parseInt(text.slice(i * 2, i * 2 + 2), 16) / 255);
}

/** Bytes as the engine holds them (0x80 = centre) to the -1..1 the pages draw. */
export function cmiBytesToFloat(bytes: Uint8Array): Float32Array {
  const out = new Float32Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) out[i] = (bytes[i] - 128) / 127;
  return out;
}

export const cmiSegmentCount = (memory: Float32Array): number => Math.max(1, Math.ceil(memory.length / CMI_SEGMENT_BYTES));

/** Segment `segment` (from 1) as its own copy, zero-filled past the end of the memory. */
export function cmiSegment(memory: Float32Array, segment: number): Float32Array {
  const out = new Float32Array(CMI_SEGMENT_BYTES);
  out.set(memory.subarray((segment - 1) * CMI_SEGMENT_BYTES, segment * CMI_SEGMENT_BYTES));
  return out;
}

/** The memory with one segment replaced (Page 6 FILL). */
export function cmiWithSegment(memory: Float32Array, segment: number, data: Float32Array): Float32Array {
  const out = new Float32Array(Math.max(memory.length, segment * CMI_SEGMENT_BYTES));
  out.set(memory);
  out.set(data.subarray(0, CMI_SEGMENT_BYTES), (segment - 1) * CMI_SEGMENT_BYTES);
  return out;
}

export type CmiSegmentShape = 'triangle' | 'sawtooth' | 'square';

/** One cycle of a Page 6 icon; `width` is the pulse width of the square in percent (1 to 99). */
export function cmiShape(shape: CmiSegmentShape, width = 50): Float32Array {
  const out = new Float32Array(CMI_SEGMENT_BYTES);
  for (let i = 0; i < out.length; i++) {
    const t = i / out.length;
    out[i] = shape === 'sawtooth' ? 2 * t - 1
      : shape === 'square' ? (t * 100 < Math.max(1, Math.min(99, width)) ? 1 : -1)
        : 1 - 4 * Math.abs(t - 0.5);
  }
  return out;
}

export type CmiSegmentCommand = 'GAIN' | 'INVERT' | 'REVERSE' | 'ZERO' | 'NOISE';

/** A Page 6 command on one segment. GAIN takes percent (100 = unchanged) and stops at full scale. */
export function cmiSegmentCommand(data: Float32Array, command: CmiSegmentCommand, argument = 100, random: () => number = Math.random): Float32Array {
  const out = new Float32Array(data.length);
  for (let i = 0; i < data.length; i++) {
    out[i] = command === 'GAIN' ? Math.max(-1, Math.min(1, data[i] * argument / 100))
      : command === 'INVERT' ? -data[i]
        : command === 'REVERSE' ? data[data.length - 1 - i]
          : command === 'NOISE' ? random() * 2 - 1
            : 0;
  }
  return out;
}

/** MERGE: the segments between `from` and `to` become a straight cross-fade from the one to the other. */
export function cmiMerge(memory: Float32Array, from: number, to: number): Float32Array {
  const lo = Math.min(from, to), hi = Math.max(from, to);
  if (hi - lo < 2 || hi > cmiSegmentCount(memory)) return memory;
  const first = cmiSegment(memory, lo), last = cmiSegment(memory, hi);
  const out = new Float32Array(memory);
  for (let s = lo + 1; s < hi; s++) {
    const mix = (s - lo) / (hi - lo);
    for (let i = 0; i < CMI_SEGMENT_BYTES; i++) out[(s - 1) * CMI_SEGMENT_BYTES + i] = first[i] * (1 - mix) + last[i] * mix;
  }
  return out;
}

/** Level of the first `count` harmonics in every `step`-th segment (highest level in the memory = 1), for Page 4. */
export function cmiHarmonicProfiles(memory: Float32Array, count: number, step = 1): number[][] {
  const profiles: number[][] = [];
  let top = 0;
  for (let s = 1; s <= cmiSegmentCount(memory); s += step) {
    const data = cmiSegment(memory, s);
    const levels: number[] = [];
    for (let h = 1; h <= count; h++) {
      let re = 0, im = 0;
      const w = (2 * Math.PI * h) / CMI_SEGMENT_BYTES;
      for (let i = 0; i < CMI_SEGMENT_BYTES; i++) { re += data[i] * Math.cos(w * i); im += data[i] * Math.sin(w * i); }
      const level = Math.hypot(re, im);
      top = Math.max(top, level);
      levels.push(level);
    }
    profiles.push(levels);
  }
  return profiles.map((levels) => levels.map((v) => (top ? v / top : 0)));
}
