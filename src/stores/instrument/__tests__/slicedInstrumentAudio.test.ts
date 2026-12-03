/**
 * A slice instrument owns the audio of its slice: the bytes the play-time module and every
 * exporter read are the slice frames, not the whole break (the bug: each slice played the break).
 */
import { describe, it, expect } from 'vitest';
import { buildSlicedInstruments, buildDrumKitFromSlices, snapCut, type SliceAudio } from '../sampleOperations';
import { decodeWavBytes } from '@/bridge/analysis/SampleSpectrum';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { BeatSlice } from '@typedefs/beatSlicer';

const RATE = 44100;
const FRAMES = 8000;
const pcm = Float32Array.from({ length: FRAMES }, (_, i) => Math.sin(i * 0.013) * 0.8);
const audio: SliceAudio = { numberOfChannels: 1, sampleRate: RATE, getChannelData: () => pcm };
const source = { id: 1, name: 'Break', type: 'sample', synthType: 'Sampler', sample: { url: 'data:break', baseNote: 'C-4' } } as unknown as InstrumentConfig;
const slices: BeatSlice[] = [
  { id: 'a', startFrame: 0, endFrame: 2000, startTime: 0, endTime: 2000 / RATE, confidence: 1 },
  { id: 'b', startFrame: 3000, endFrame: 5500, startTime: 3000 / RATE, endTime: 5500 / RATE, confidence: 1 },
];

const FADE = Math.round(RATE * 0.0015);

function expectSliceAudio(inst: InstrumentConfig, slice: BeatSlice, reverse = false): void {
  const decoded = decodeWavBytes(new Uint8Array(inst.sample!.audioBuffer!))!;
  expect(decoded.sampleRate).toBe(RATE);
  const cut = snapCut(audio, slice.startFrame, slice.endFrame);
  expect(decoded.pcm.length).toBe(cut.end - cut.start);
  const want = pcm.slice(cut.start, cut.end);
  // The faded tail (the head once reversed) is checked by the click-free test.
  const from = reverse ? FADE : 0;
  const to = reverse ? want.length : want.length - FADE;
  if (reverse) want.reverse();
  for (let i = from; i < to; i += 97) expect(decoded.pcm[i]).toBeCloseTo(want[i], 3);
  expect(inst.sample!.url.startsWith('data:audio/wav;base64,')).toBe(true);
}

describe('slice instruments carry their own slice audio', () => {
  it('buildSlicedInstruments: forward and reversed', () => {
    const forward = buildSlicedInstruments(source, slices, [10, 11], audio);
    forward.forEach((inst, i) => expectSliceAudio(inst, slices[i]));
    const reversed = buildSlicedInstruments(source, slices, [12, 13], audio, 'Reverse', true);
    reversed.forEach((inst, i) => expectSliceAudio(inst, slices[i], true));
  });

  it('buildDrumKitFromSlices writes the same slice WAVs', () => {
    const { sliceInstruments } = buildDrumKitFromSlices(source, slices, audio, [20, 21], 22);
    sliceInstruments.forEach((inst, i) => expectSliceAudio(inst, slices[i]));
  });

  it('cuts click-free: edges move back onto zero crossings, the tail fades to silence', () => {
    for (const slice of slices) {
      const cut = snapCut(audio, slice.startFrame, slice.endFrame);
      expect(cut.end).toBeLessThanOrEqual(slice.endFrame);
      expect(slice.endFrame - cut.end).toBeLessThanOrEqual(Math.round(RATE * 0.002));
      if (cut.end !== slice.endFrame) expect(pcm[cut.end - 1] < 0).not.toBe(pcm[cut.end] < 0);
    }
    const [inst] = buildSlicedInstruments(source, slices, [30, 31], audio);
    const decoded = decodeWavBytes(new Uint8Array(inst.sample!.audioBuffer!))!;
    expect(Math.abs(decoded.pcm[decoded.pcm.length - 1])).toBeLessThan(1e-3);
  });
});
