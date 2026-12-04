/**
 * Sample allocators share the slice rule: in a song with a sample slot limit (a loaded MOD) a new
 * Sampler takes the lowest empty slot, or nothing is created and the user is warned. And undo of a
 * slice that reused an empty slot puts the slot back exactly (empty, its message name, same id).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useInstrumentStore, useFormatStore } from '@/stores';
import { applyInstrumentChanges } from '@/stores/useTrackerStore';
import { sliceInstrumentIds } from '@/lib/audio/breakPatternToTracker';
import { bufferToWav } from '@/utils/audio/SampleProcessing';
import { decodeWavBytes } from '@/bridge/analysis/SampleSpectrum';
import type { InstrumentChange } from '@/stores/useHistoryStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { BeatSlice } from '@typedefs/beatSlicer';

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

const breakWav = bufferToWav({ numberOfChannels: 1, sampleRate: 11025, length: 11025,
  getChannelData: () => Float32Array.from({ length: 11025 }, (_, i) => Math.sin(i * 0.05) * 0.8) });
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
const inst = (id: number) => useInstrumentStore.getState().instruments.find((i) => i.id === id);
const newSampler = (name: string) => ({ id: 0, name, type: 'sample', synthType: 'Sampler', sample: pcmSample() }) as unknown as InstrumentConfig;

afterEach(() => { useFormatStore.setState({ libopenmptFileData: null, songFormat: null } as never); });

describe('undo of a slice that reused an empty slot', () => {
  it('undo puts the empty slot back with its message name and same id; redo brings the slice back', async () => {
    loadMod(19);
    const emptyBefore = structuredClone(inst(20)!);
    const slice: BeatSlice = { id: 's', startFrame: 0, endFrame: 10000, startTime: 0, endTime: 0.2, confidence: 1 };
    const created: InstrumentChange[] = [];
    const ids = await sliceInstrumentIds(inst(1)!, [slice], [0], false, created);
    expect(ids.get(0)).toBe(20);
    expect(created).toHaveLength(1);
    expect(created[0].before).toMatchObject({ id: 20, name: 'greets to all' });
    expect(inst(20)!.sample!.audioBuffer!.byteLength).toBeGreaterThan(0);

    applyInstrumentChanges(created, 'undo');
    const undone = inst(20)!;
    expect(useInstrumentStore.getState().instruments).toHaveLength(31);
    expect(undone.name).toBe('greets to all');
    expect(undone.synthType).toBe('Sampler');
    expect(undone.sample?.audioBuffer).toBeUndefined();
    expect(undone.sample?.url).toBeUndefined();
    expect(undone).toEqual(expect.objectContaining({ id: emptyBefore.id, name: emptyBefore.name, synthType: emptyBefore.synthType }));

    applyInstrumentChanges(created, 'redo');
    expect(inst(20)!.sample!.audioBuffer!.byteLength).toBeGreaterThan(0);
    expect(inst(20)!.sample).toMatchObject({ sourceInstrumentId: 1 });
  });
});

describe('addInstrument respects the sample slot limit', () => {
  it('a new nameless Sampler takes the lowest empty slot and keeps its message name', () => {
    loadMod(19);
    useInstrumentStore.getState().addInstrument(newSampler(''));
    expect(useInstrumentStore.getState().instruments).toHaveLength(31);
    expect(inst(20)!.name).toBe('greets to all');
    expect(inst(20)!.sample!.audioBuffer!.byteLength).toBeGreaterThan(0);
  });

  it('a named Sampler takes the slot with its own name', () => {
    loadMod(19);
    useInstrumentStore.getState().addInstrument(newSampler('Kick'));
    expect(inst(20)!.name).toBe('Kick');
  });

  it('a full MOD creates nothing and warns', async () => {
    const { notify } = await import('@/stores/useNotificationStore');
    const warn = vi.spyOn(notify, 'warning');
    loadMod(31);
    const before = useInstrumentStore.getState().instruments;
    useInstrumentStore.getState().addInstrument(newSampler('Kick'));
    expect(useInstrumentStore.getState().instruments).toBe(before);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a song without a limit appends after the highest id', () => {
    loadMod(31);
    useFormatStore.setState({ libopenmptFileData: null, songFormat: null } as never);
    useInstrumentStore.getState().addInstrument(newSampler('Kick'));
    expect(inst(32)!.name).toBe('Kick');
  });
});

describe('cloneInstrument respects the sample slot limit', () => {
  it('the clone takes the lowest empty slot with its own name', () => {
    loadMod(19);
    useInstrumentStore.setState({ instruments: useInstrumentStore.getState().instruments.map((i) => (i.id === 1 ? { ...i, name: 'Snare' } : i)) });
    const id = useInstrumentStore.getState().cloneInstrument(1);
    expect(id).toBe(20);
    expect(useInstrumentStore.getState().instruments).toHaveLength(31);
    expect(inst(20)!.name).toBe('Snare (Copy)');
    expect(inst(20)!.sample!.audioBuffer!.byteLength).toBeGreaterThan(0);
  });

  it('a full MOD clones nothing and returns -1', () => {
    loadMod(31);
    const before = useInstrumentStore.getState().instruments;
    expect(useInstrumentStore.getState().cloneInstrument(1)).toBe(-1);
    expect(useInstrumentStore.getState().instruments).toBe(before);
  });

  it('a song without a limit appends after the highest id', () => {
    loadMod(31);
    useFormatStore.setState({ libopenmptFileData: null, songFormat: null } as never);
    expect(useInstrumentStore.getState().cloneInstrument(1)).toBe(32);
  });
});
