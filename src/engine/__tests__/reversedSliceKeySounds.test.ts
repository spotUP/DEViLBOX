import { describe, it, expect } from 'vitest';
import { sliceSeconds, reversedSliceFrames } from '../sliceRange';

// A 44.1 kHz break of 4 s whose frame i holds the value i, so a played frame names its source frame.
const SRC = 44100;
const breakFrames = 4 * SRC;
const ramp = (n: number, rate: number) => Float32Array.from({ length: n }, (_, i) => Math.round(i * SRC / rate));

/** What a key plays, as source frame numbers: the whole buffer when it is the slice, else the reversed range. */
function played(sample: { sliceStart: number; sliceEnd: number; sampleRate: number; reverse: boolean }, buffer: Float32Array, rate: number): Float32Array {
  const range = sliceSeconds(sample, buffer.length / rate, rate);
  if (!range) return buffer; // own audio: played as built, reversed (or not) at build time
  return sample.reverse ? reversedSliceFrames(buffer, rate, range) : buffer.slice(Math.round(range.start * rate), Math.round(range.end * rate));
}

/** An own-audio slice as sliceWav builds it at the source rate, then decoded at `rate`. */
const ownAudio = (start: number, end: number, rate: number) =>
  Float32Array.from({ length: Math.round((end - start) * rate / SRC) }, (_, i) => Math.round(start + i * SRC / rate)).reverse();

describe('a reversed slice plays its own audio, reversed once', () => {
  for (const rate of [SRC, 48000]) {
    const at = `at ${rate / 1000} kHz`;

    it(`whole-break buffer, middle slice, ${at}`, () => {
      const out = played({ sliceStart: 88200, sliceEnd: 110250, sampleRate: SRC, reverse: true }, ramp(Math.round(breakFrames * rate / SRC), rate), rate);
      expect(out.length).toBe(Math.round(22050 * rate / SRC));
      expect(out[0]).toBeGreaterThan(110240); // starts at the slice end, not at source frame 110250 * rate / SRC
      expect(out[out.length - 1]).toBe(88200);
    });

    it(`whole-break buffer, last slice ending at the break end, ${at}`, () => {
      const out = played({ sliceStart: 132300, sliceEnd: breakFrames, sampleRate: SRC, reverse: true }, ramp(Math.round(breakFrames * rate / SRC), rate), rate);
      expect(out[0]).toBeGreaterThan(breakFrames - 3);
      expect(out[out.length - 1]).toBe(132300);
    });

    it(`whole-break buffer, first slice, ${at}`, () => {
      const out = played({ sliceStart: 0, sliceEnd: 22050, sampleRate: SRC, reverse: true }, ramp(Math.round(breakFrames * rate / SRC), rate), rate);
      expect(out[0]).toBeGreaterThan(22040);
      expect(out[out.length - 1]).toBe(0);
    });

    it(`per-slice audio, middle slice, already reversed: played as is, ${at}`, () => {
      const own = ownAudio(88200, 110250, rate);
      const out = played({ sliceStart: 88200, sliceEnd: 110250, sampleRate: SRC, reverse: true }, own, rate);
      expect(out).toBe(own);
      expect(out[0]).toBeGreaterThan(110240);
    });

    it(`per-slice audio, first slice, already reversed: not reversed a second time, ${at}`, () => {
      const own = ownAudio(0, 22050, rate);
      const out = played({ sliceStart: 0, sliceEnd: 22050, sampleRate: SRC, reverse: true }, own, rate);
      expect(out).toBe(own);
      expect(out[0]).toBeGreaterThan(22040);
      expect(out[out.length - 1]).toBe(0);
    });
  }
});
