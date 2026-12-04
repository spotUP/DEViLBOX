/**
 * Drum Kit of a Furnace PCM voice: one Furnace instrument whose note map plays slice i on the
 * Sampler kit's key 36 + i, each slice its own chip-rate PCM sample.
 */
import { describe, it, expect } from 'vitest';
import { buildFurnaceDrumKit } from '../furnaceDrumKit';
import { buildFurnaceSlicedInstruments, DRUM_KIT_FIRST_MIDI, snapCut, type SliceAudio } from '../sampleOperations';
import { readNoteMapEntry } from '@/lib/furnace/noteMap';
import { moduleIns2Of } from '@/engine/furnace-dispatch/ins2Uploads';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { BeatSlice } from '@typedefs/beatSlicer';
import type { FurnaceUserSample } from '@/types/instrument/furnace';

// FurnaceDispatchEngine.dispatchNoteOfMidi (not imported: it pulls the whole engine).
const dispatchNoteOfMidi = (midi: number) => midi + 48;
const RATE = 18519;
const CTX = 48000;
const data = Int16Array.from({ length: 9000 }, (_, i) => Math.round(Math.sin(i * 0.021) * 20000 + Math.sin(i * 0.17) * 5000));
const pcm: FurnaceUserSample = { name: 'Break', data, rate: RATE };
const source = {
  id: 3, name: 'Break', type: 'synth', synthType: 'FurnaceOPNB', volume: -3, pan: 0, effects: [{ id: 'fx' }],
  furnace: { chipType: 9, divInsType: 37, algorithm: 0, feedback: 0, userSample: pcm },
} as unknown as InstrumentConfig;
const chipSlices: BeatSlice[] = [
  { id: 'a', startFrame: 0, endFrame: 1500, startTime: 0, endTime: 0, confidence: 1 },
  { id: 'b', startFrame: 2200, endFrame: 4100, startTime: 0, endTime: 0, confidence: 1, label: 'Snare' },
  { id: 'c', startFrame: 5000, endFrame: 8800, startTime: 0, endTime: 0, confidence: 1 },
];
// The slicer cuts its own decode at the context rate.
const slices = chipSlices.map((s) => ({ ...s, startFrame: Math.round(s.startFrame * CTX / RATE), endFrame: Math.round(s.endFrame * CTX / RATE) }));

describe('buildFurnaceDrumKit', () => {
  const kit = buildFurnaceDrumKit(source, slices, 20, pcm, 'Kit', CTX);
  const f = kit.furnace!;

  it('is one Furnace instrument on the source chip and voice type', () => {
    expect(kit).toMatchObject({ id: 20, name: 'Break Kit', synthType: 'FurnaceOPNB', effects: [] });
    expect(f).toMatchObject({ chipType: 9, divInsType: 37, userSample: undefined });
    expect(f.amiga).toMatchObject({ useNoteMap: true, useSample: true, useWave: false, initSample: 0 });
  });

  it('gives each slice its own sample, cut at chip rate like the slice instruments', () => {
    const want = buildFurnaceSlicedInstruments(source, slices, [1, 2, 3], pcm, 'Slice', false, CTX);
    expect(f.userSamples).toHaveLength(3);
    f.userSamples!.forEach((s, i) => {
      expect(s.rate).toBe(RATE);
      expect(s.data.length).toBeGreaterThan(0);
      expect(Array.from(s.data)).toEqual(Array.from(want[i].furnace!.userSample!.data));
    });
    expect(new Set(f.userSamples!.map((s) => s.data)).size).toBe(3);
    // Independently: each sample is the source PCM at the chip-rate cut, exactly, outside the end fade.
    const floats = Float32Array.from(data, (v) => v / 32768);
    const audio: SliceAudio = { numberOfChannels: 1, sampleRate: RATE, getChannelData: () => floats };
    const fade = Math.round(RATE * 0.0015);
    f.userSamples!.forEach((s, i) => {
      const cut = snapCut(audio, chipSlices[i].startFrame, chipSlices[i].endFrame);
      expect(s.data.length).toBe(cut.end - cut.start);
      expect(Array.from(s.data.subarray(0, s.data.length - fade))).toEqual(Array.from(data.subarray(cut.start, cut.end - fade)));
    });
    expect(f.userSamples!.map((s) => s.name)).toEqual(['Slice 1', 'Snare', 'Slice 3']);
  });

  it('maps slice i to the Sampler kit key 36 + i at the sample rate, nothing elsewhere', () => {
    const map = f.amiga!.noteMap.map((e, n) => readNoteMapEntry(e, n));
    expect(map).toHaveLength(180);
    const keys = [0, 1, 2].map((i) => dispatchNoteOfMidi(DRUM_KIT_FIRST_MIDI + i));
    keys.forEach((n, i) => expect(map[n]).toEqual({ freq: 108, map: i }));
    expect(map.filter((e) => e.map >= 0)).toHaveLength(3);
  });

  it('leaves the source untouched', () => {
    expect(source.furnace!.userSample!.data).toBe(data);
    expect(source.furnace!.amiga).toBeUndefined();
    expect(data[1499]).not.toBe(0);
  });
});

describe('kits and slices cut from a module voice', () => {
  const moduleVoice = {
    ...source, rawBinaryData: new Uint8Array([1]),
    furnace: { ...source.furnace, furnaceIndex: 12, rawBinaryData: new Uint8Array([0x49, 0x4e, 0x53, 0x32, 0, 0, 0, 0]) },
  } as unknown as InstrumentConfig;

  it('play their own samples, not the source voice: no INS2 blob, no module slot', () => {
    const kit = buildFurnaceDrumKit(moduleVoice, slices, 21, pcm, 'Kit', CTX);
    const [slice] = buildFurnaceSlicedInstruments(moduleVoice, slices, [22], pcm, 'Slice', false, CTX);
    for (const made of [kit, slice]) {
      expect(moduleIns2Of(made)).toBeNull();
      expect(made.furnace?.furnaceIndex).toBeUndefined();
    }
    expect(kit.furnace?.userSamples).toHaveLength(slices.length);
    // The source voice keeps its module identity.
    expect(moduleIns2Of(moduleVoice)).not.toBeNull();
  });
});
