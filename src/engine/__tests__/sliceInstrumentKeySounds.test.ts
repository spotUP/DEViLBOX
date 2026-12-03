import { describe, it, expect } from 'vitest';
import { sliceStartOffset } from '../sliceRange';

// A 44.1 kHz break, slice 5 at frames 88200..110250 (2.0 s .. 2.5 s).
const slice = { sliceStart: 88200, sliceEnd: 110250, sampleRate: 44100 };

describe('a key on a slice instrument sounds', () => {
  it('plays an own-audio slice whole when decoded at 48 kHz (was: started past its end, silent)', () => {
    const decodedFrames = Math.round((110250 - 88200) * 48000 / 44100); // 24000 > 22050 frame range
    expect(sliceStartOffset(slice, decodedFrames / 48000, 48000)).toBeNull();
  });

  it('plays an own-audio slice whole when the zero-crossing snap made the cut a few frames longer', () => {
    expect(sliceStartOffset(slice, (110250 - 88200 + 30) / 44100, 44100)).toBeNull();
  });

  it('still plays the range of a reference slice that holds the whole break, in source seconds', () => {
    const breakSeconds = 8;
    expect(sliceStartOffset(slice, breakSeconds, 48000)).toBeCloseTo(2.0, 6);
    expect(sliceStartOffset(slice, breakSeconds, 44100)).toBeCloseTo(2.0, 6);
  });

  it('plays a plain sample (no slice range) whole', () => {
    expect(sliceStartOffset({ sampleRate: 44100 }, 8, 44100)).toBeNull();
    expect(sliceStartOffset(undefined, 8, 44100)).toBeNull();
  });
});
