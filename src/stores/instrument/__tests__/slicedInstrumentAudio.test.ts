/**
 * A slice instrument owns the audio of its slice: the bytes the play-time module and every
 * exporter read are the slice frames, not the whole break (the bug: each slice played the break).
 */
import { describe, it, expect, vi } from 'vitest';
import { useInstrumentStore, useFormatStore } from '@/stores';
import { bufferToWav } from '@/utils/audio/SampleProcessing';
import { setDevilboxAudioContext } from '@/utils/audio-context';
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

// Owner bug "the sliced samples are empty": the break dropped on the app is a Sampler with its WAV
// bytes in sample.audioBuffer and sample.url ''. The engine decodes like Chrome: at the context rate.
const CTX_RATE = 48000;
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({
    decodeAudioData: async (bytes: ArrayBuffer) => {
      const wav = decodeWavBytes(new Uint8Array(bytes))!;
      const length = Math.round(wav.pcm.length * CTX_RATE / wav.sampleRate);
      const out = Float32Array.from({ length }, (_, i) => wav.pcm[Math.min(wav.pcm.length - 1, Math.floor(i * wav.sampleRate / CTX_RATE))]);
      return { numberOfChannels: 1, sampleRate: CTX_RATE, length, duration: length / CTX_RATE, getChannelData: () => out };
    },
  }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));

describe('createSlicedInstruments reads the break from its stored bytes', () => {
  const FILE_RATE = 11025;
  const breakWav = bufferToWav({ numberOfChannels: 1, sampleRate: FILE_RATE, length: 11025,
    getChannelData: () => Float32Array.from({ length: 11025 }, (_, i) => Math.sin(i * 0.05) * 0.8) });
  // Slice frames are the slicer's decode: the context rate.
  const ctxSlices: BeatSlice[] = [
    { id: 'a', startFrame: 0, endFrame: 12000, startTime: 0, endTime: 0.25, confidence: 1 },
    { id: 'b', startFrame: 24000, endFrame: 36000, startTime: 0.5, endTime: 0.75, confidence: 1 },
  ];

  it('a break with bytes and no url (dropped on the app) still makes its slices, with their audio', async () => {
    useInstrumentStore.setState({ instruments: [] });
    // The sample record UnifiedFileLoader.loadAudioSample writes.
    const sourceId = useInstrumentStore.getState().createInstrument({ name: 'Break', synthType: 'Sampler', sample: {
      audioBuffer: breakWav.slice(0), url: '', baseNote: 'C4', detune: 0, loop: false, loopStart: 0,
      loopEnd: 44100, reverse: false, playbackRate: 1, sampleRate: CTX_RATE,
    } });
    const ids = await useInstrumentStore.getState().createSlicedInstruments(sourceId, ctxSlices);
    expect(ids).toHaveLength(2);
    for (const id of ids) {
      const inst = useInstrumentStore.getState().instruments.find((i) => i.id === id)!;
      const pcm = decodeWavBytes(new Uint8Array(inst.sample!.audioBuffer!))!.pcm;
      expect(pcm.length).toBeGreaterThan(11000);
      expect(Math.max(...pcm.map(Math.abs))).toBeGreaterThan(0.5);
    }
  });

  it('a Furnace PCM voice makes Furnace slices: same chip, the slice PCM as userSample, cut at the chip rate', async () => {
    setDevilboxAudioContext({ sampleRate: CTX_RATE } as AudioContext);
    useInstrumentStore.setState({ instruments: [] });
    const CHIP_RATE = 12000;
    const data = Int16Array.from({ length: CHIP_RATE }, (_, i) => Math.round(Math.sin(i * 0.05) * 20000));
    const sourceId = useInstrumentStore.getState().createInstrument({ name: 'Break', synthType: 'FurnaceOPNB',
      furnace: { chipType: 9, divInsType: 37, userSample: { name: 'Break', data, rate: CHIP_RATE } } } as unknown as Partial<InstrumentConfig>);
    // ctxSlices: 0.25 s each at 48000 = 3000 frames at 12000.
    const ids = await useInstrumentStore.getState().createSlicedInstruments(sourceId, ctxSlices);
    expect(ids).toHaveLength(2);
    ids.forEach((id, n) => {
      const inst = useInstrumentStore.getState().instruments.find((i) => i.id === id)!;
      expect(inst.synthType).toBe('FurnaceOPNB');
      const cut = inst.furnace!.userSample!;
      expect(cut.rate).toBe(CHIP_RATE);
      expect(Math.abs(cut.data.length - 3000)).toBeLessThan(30);
      expect(Math.max(...Array.from(cut.data, Math.abs))).toBeGreaterThan(15000);
      expect(inst.sample).toMatchObject({ sourceInstrumentId: sourceId, sliceStart: ctxSlices[n].startFrame });
    });
  });

  it('a Furnace voice playing a loaded module sample (amiga.initSample, no userSample) makes Furnace slices of that PCM', async () => {
    setDevilboxAudioContext({ sampleRate: CTX_RATE } as AudioContext);
    useInstrumentStore.setState({ instruments: [] });
    const CHIP_RATE = 12000;
    // Two halves of different shape, so the two slices are different PCM.
    const data = Int16Array.from({ length: CHIP_RATE }, (_, i) => Math.round(Math.sin(i * (i < 6000 ? 0.05 : 0.31)) * 20000));
    const floats = Float32Array.from(data, (v) => v / 32768);
    const chipAudio: SliceAudio = { numberOfChannels: 1, sampleRate: CHIP_RATE, getChannelData: () => floats };
    const other = { name: 'Other', data: new Int16Array(100), rate: 8000, depth: 16, loopStart: -1, loopEnd: -1, loopMode: 0 };
    useFormatStore.setState({ furnaceSamples: [other, { name: 'Break', data, rate: CHIP_RATE, depth: 16, loopStart: -1, loopEnd: -1, loopMode: 0 }] });
    const sourceId = useInstrumentStore.getState().createInstrument({ name: 'Break', synthType: 'FurnaceOPNB',
      furnace: { chipType: 9, divInsType: 37, amiga: { initSample: 1, useNoteMap: false, useSample: true, useWave: false, waveLen: 32, noteMap: [] } } } as unknown as Partial<InstrumentConfig>);
    const ids = await useInstrumentStore.getState().createSlicedInstruments(sourceId, ctxSlices);
    expect(ids).toHaveLength(2);
    const cuts = ids.map((id) => useInstrumentStore.getState().instruments.find((i) => i.id === id)!.furnace!.userSample!);
    cuts.forEach((cut, n) => {
      expect(cut.rate).toBe(CHIP_RATE);
      expect(Math.abs(cut.data.length - 3000)).toBeLessThan(30);
      expect(Math.max(...Array.from(cut.data, Math.abs))).toBeGreaterThan(15000);
      // The slice is the module sample's frames from the snapped slice start (12000 / 48000 scale).
      const { start } = snapCut(chipAudio, Math.round(ctxSlices[n].startFrame / 4), Math.round(ctxSlices[n].endFrame / 4));
      expect(Array.from(cut.data.subarray(0, 50))).toEqual(Array.from(data.subarray(start, start + 50)));
    });
    expect(Array.from(cuts[0].data.subarray(0, 200))).not.toEqual(Array.from(cuts[1].data.subarray(0, 200)));
    // The module sample itself is untouched.
    expect(useFormatStore.getState().furnaceSamples![1].data).toBe(data);
    useFormatStore.setState({ furnaceSamples: null });
  });
});

// Bug: a loaded MOD fills ids 1-31 (empty slots included), so slices took ids 32+, which the soundlib
// refuses (openmpt_soundlib_bridge.cpp:613): silent in the song, lost on save. Owner rule: reuse
// empty slots within the format limit, else refuse and create nothing.
describe('createSlicedInstruments respects the song sample slot limit', () => {
  const FILE_RATE = 11025;
  const breakWav = bufferToWav({ numberOfChannels: 1, sampleRate: FILE_RATE, length: 11025,
    getChannelData: () => Float32Array.from({ length: 11025 }, (_, i) => Math.sin(i * 0.05) * 0.8) });
  const threeSlices: BeatSlice[] = [0, 1, 2].map((k) => ({
    id: `s${k}`, startFrame: k * 12000, endFrame: k * 12000 + 10000, startTime: k * 0.25, endTime: k * 0.25 + 0.2, confidence: 1,
  }));
  const pcmSample = () => ({ audioBuffer: breakWav.slice(0), url: '', baseNote: 'C4', detune: 0, loop: false,
    loopStart: 0, loopEnd: 0, reverse: false, playbackRate: 1, sampleRate: CTX_RATE });
  /** A loaded MOD's 31 slots: `filled` hold PCM, the rest are empty Samplers (slot 20 keeps a message name). */
  function loadMod(filled: number): void {
    const instruments = Array.from({ length: 31 }, (_, i) => ({
      id: i + 1, name: i + 1 === 20 ? 'greets to all' : '', type: 'sample', synthType: 'Sampler',
      sample: i < filled ? pcmSample() : undefined,
    })) as unknown as InstrumentConfig[];
    useInstrumentStore.setState({ instruments });
    useFormatStore.setState({ libopenmptFileData: new ArrayBuffer(16), songFormat: 'MOD' } as never);
  }

  it('a MOD with empty slots takes slices in them, ids within 31, message names kept', async () => {
    loadMod(18);
    const ids = await useInstrumentStore.getState().createSlicedInstruments(1, threeSlices);
    expect(ids).toEqual([19, 20, 21]);
    const insts = useInstrumentStore.getState().instruments;
    expect(insts).toHaveLength(31);
    for (const id of ids) expect(insts.find((i) => i.id === id)!.sample!.audioBuffer!.byteLength).toBeGreaterThan(0);
    expect(insts.find((i) => i.id === 20)!.name).toBe('greets to all');
  });

  it('a MOD with too few empty slots creates nothing and warns with the counts', async () => {
    const { notify } = await import('@/stores/useNotificationStore');
    const warn = vi.spyOn(notify, 'warning');
    loadMod(29);
    const before = useInstrumentStore.getState().instruments;
    const ids = await useInstrumentStore.getState().createSlicedInstruments(1, threeSlices);
    expect(ids).toEqual([]);
    expect(useInstrumentStore.getState().instruments).toBe(before);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('2 free of 31, 3 needed'));
    warn.mockRestore();
  });

  it('a song without a format limit still appends after the highest id', async () => {
    loadMod(31);
    useFormatStore.setState({ libopenmptFileData: null, songFormat: null } as never);
    const ids = await useInstrumentStore.getState().createSlicedInstruments(1, threeSlices);
    expect(ids).toEqual([32, 33, 34]);
  });
});
