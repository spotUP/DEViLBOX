import { describe, expect, it } from 'vitest';
import { moduleSampleToUserSample, moduleSampleWithEdit, userSampleFromWavDataUrl, userSampleToWavDataUrl, userSampleWithEdit } from '../userSampleWav';
import type { BeatSlice } from '@/types/beatSlicer';
import { DEFAULT_BEAT_SLICE_CONFIG } from '@/types/beatSlicer';

describe('userSample <-> sample editor WAV', () => {
  it('round-trips PCM and rate; a resampled edit carries its new rate', () => {
    const original = { name: 'kick', data: new Int16Array([0, 1200, -1200, 32767, -32768, 5]), rate: 18500 };
    const back = userSampleFromWavDataUrl(userSampleToWavDataUrl(original), 'kick');
    expect(Array.from(back.data)).toEqual(Array.from(original.data));
    expect(back.rate).toBe(18500);
    expect(userSampleFromWavDataUrl(userSampleToWavDataUrl({ ...original, rate: 11025 }), 'kick').rate).toBe(11025);
  });
});

describe('beat slicer slices on a Furnace sample', () => {
  const slice: BeatSlice = { id: 's1', startFrame: 0, endFrame: 3, startTime: 0, endTime: 3 / 18500, confidence: 1 };
  const base = { name: 'kick', data: new Int16Array([0, 1200, -1200, 5]), rate: 18500 };

  it('saves slices on the sample, keeps them through a WAV edit, and ignores updates that change nothing', () => {
    const sliced = userSampleWithEdit(base, { sample: { slices: [slice], sliceConfig: DEFAULT_BEAT_SLICE_CONFIG } })!;
    expect(sliced.slices).toEqual([slice]);
    expect(sliced.data).toBe(base.data);
    const resampled = userSampleWithEdit(sliced, { parameters: { sampleUrl: userSampleToWavDataUrl({ ...base, rate: 11025 }) } })!;
    expect(resampled.rate).toBe(11025);
    expect(resampled.slices).toEqual([slice]);
    expect(userSampleWithEdit(sliced, { sample: { slices: sliced.slices, sliceConfig: sliced.sliceConfig } })).toBeUndefined();
  });

  it('carries slices into and out of a module sample', () => {
    const mod = { data: base.data, rate: base.rate, depth: 16, loopStart: -1, loopEnd: -1, loopMode: 0, name: 'kick' };
    const edited = moduleSampleWithEdit(mod, { ...moduleSampleToUserSample(mod)!, slices: [slice] });
    expect(edited.slices).toEqual([slice]);
    expect(moduleSampleToUserSample(edited)!.slices).toEqual([slice]);
  });
});
