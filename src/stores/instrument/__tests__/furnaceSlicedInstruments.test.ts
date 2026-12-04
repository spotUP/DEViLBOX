/**
 * A slice of a Furnace PCM voice (Neo Geo ADPCM-A here) becomes a copy of that Furnace instrument whose
 * userSample is the slice's PCM, so the chip plays it; not a Sampler the chip cannot play.
 */
import { describe, it, expect } from 'vitest';
import { buildFurnaceSlicedInstruments, snapCut, type SliceAudio } from '../sampleOperations';
import { decodeAudioWithWavFallback } from '@/utils/audio/wavParser';
import { userSampleToWavDataUrl } from '@/engine/furnace-dispatch/userSampleWav';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { BeatSlice } from '@typedefs/beatSlicer';
import type { FurnaceUserSample } from '@/types/instrument/furnace';

const RATE = 18519;
const FRAMES = 6000;
const data = Int16Array.from({ length: FRAMES }, (_, i) => Math.round(Math.sin(i * 0.021) * 20000 + Math.sin(i * 0.17) * 5000));
const pcm: FurnaceUserSample = { name: 'Break', data, rate: RATE };
const floats = Float32Array.from(data, (v) => v / 32768);
const audio: SliceAudio = { numberOfChannels: 1, sampleRate: RATE, getChannelData: () => floats };
const source = {
  id: 3, name: 'Break', type: 'synth', synthType: 'FurnaceOPNB', volume: -3, pan: 0, effects: [{ id: 'fx' }],
  furnace: { chipType: 9, divInsType: 37, algorithm: 0, feedback: 0, userSample: { ...pcm, slices: [] } },
} as unknown as InstrumentConfig;
const slices: BeatSlice[] = [
  { id: 'a', startFrame: 0, endFrame: 1500, startTime: 0, endTime: 1500 / RATE, confidence: 1 },
  { id: 'b', startFrame: 2200, endFrame: 4100, startTime: 2200 / RATE, endTime: 4100 / RATE, confidence: 1, label: 'Snare' },
];
const FADE = Math.round(RATE * 0.0015);

function expectSlicePcm(inst: InstrumentConfig, slice: BeatSlice, reverse: boolean): void {
  const got = inst.furnace!.userSample!;
  expect(got.rate).toBe(RATE);
  const cut = snapCut(audio, slice.startFrame, slice.endFrame);
  const want = Array.from(data.subarray(cut.start, cut.end));
  if (reverse) want.reverse();
  expect(got.data.length).toBe(want.length);
  // Every frame outside the faded tail (the head once reversed) is the source frame, exactly.
  const from = reverse ? FADE : 0;
  const to = reverse ? want.length : want.length - FADE;
  expect(Array.from(got.data.subarray(from, to))).toEqual(want.slice(from, to));
  // The cut end fades to silence (click-free).
  expect(got.data[reverse ? 0 : got.data.length - 1]).toBe(0);
}

describe('buildFurnaceSlicedInstruments', () => {
  it('copies the Furnace voice with the slice PCM as its userSample', () => {
    const made = buildFurnaceSlicedInstruments(source, slices, [10, 11], pcm);
    made.forEach((inst, i) => {
      expect(inst.id).toBe(10 + i);
      expect(inst.synthType).toBe('FurnaceOPNB');
      expect(inst.furnace!.chipType).toBe(9);
      expect(inst.furnace!.divInsType).toBe(37);
      expect(inst.furnace!.userSample!.slices).toBeUndefined();
      expect(inst.effects).toEqual([]);
      expect(inst.sample).toMatchObject({ sourceInstrumentId: 3, sliceStart: slices[i].startFrame, sliceEnd: slices[i].endFrame, reverse: false });
      expectSlicePcm(inst, slices[i], false);
    });
    expect(made[1].name).toBe('Break - Snare');
    expect(made[0].name).toBe('Break - Slice 1');
    // The source is untouched.
    expect(source.furnace!.userSample!.data).toBe(data);
    expect(data[1499]).not.toBe(0);
  });

  it('slice frames at the slicer rate cut the same PCM as chip-rate frames', () => {
    // The slicer cuts its own decode (context rate, 48000); the chip PCM is at 18519.
    const CTX = 48000;
    const ctxSlices = slices.map((s) => ({ ...s, startFrame: Math.round(s.startFrame * CTX / RATE), endFrame: Math.round(s.endFrame * CTX / RATE) }));
    const made = buildFurnaceSlicedInstruments(source, ctxSlices, [10, 11], pcm, 'Slice', false, CTX);
    const want = buildFurnaceSlicedInstruments(source, slices, [10, 11], pcm);
    made.forEach((inst, i) => {
      expect(Array.from(inst.furnace!.userSample!.data)).toEqual(Array.from(want[i].furnace!.userSample!.data));
      expect(inst.sample).toMatchObject({ sliceStart: ctxSlices[i].startFrame, sliceEnd: ctxSlices[i].endFrame });
    });
  });

  it('slices of a fallback-decoded voice WAV (decodeAudioData rejects) cut at the PCM rate', async () => {
    // The editor decodes the voice WAV (written at the chip rate); the store cuts with the context rate.
    installRealWebAudio();
    const CTX = 48000;
    const ctx = { sampleRate: CTX, decodeAudioData: () => Promise.reject(new Error('rejected')) } as unknown as BaseAudioContext;
    const url = userSampleToWavDataUrl(pcm);
    const wav = Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0)).buffer;
    const decoded = await decodeAudioWithWavFallback(ctx, wav);
    expect(decoded.sampleRate).toBe(CTX);
    // The slicer's frames are frames of the decoded buffer, at its rate.
    const toBuf = decoded.sampleRate / RATE;
    const bufSlices = slices.map((s) => ({ ...s, startFrame: Math.round(s.startFrame * toBuf), endFrame: Math.round(s.endFrame * toBuf) }));
    const made = buildFurnaceSlicedInstruments(source, bufSlices, [30, 31], pcm, 'Slice', false, CTX);
    made.forEach((inst, i) => expectSlicePcm(inst, slices[i], false));
  });

  it('reverses the slice PCM and records reverse as provenance', () => {
    const made = buildFurnaceSlicedInstruments(source, slices, [20, 21], pcm, 'Reverse', true);
    made.forEach((inst, i) => {
      expect(inst.sample!.reverse).toBe(true);
      expectSlicePcm(inst, slices[i], true);
    });
    expect(made[0].name).toBe('Break - Reverse 1');
  });

  it('refuses a source that is not a Furnace instrument', () => {
    const sampler = { id: 1, name: 'S', synthType: 'Sampler' } as unknown as InstrumentConfig;
    expect(() => buildFurnaceSlicedInstruments(sampler, slices, [1, 2], pcm)).toThrow();
  });
});
