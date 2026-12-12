/**
 * Enhance All Samples (Amiga Sound Enhancer card): On runs every eligible sample
 * through the neural enhancer via the shared persist path; Off puts the exact
 * originals back; UADE samples with no chip RAM pointer are skipped and counted.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useInstrumentStore } from '@/stores';
import type { InstrumentConfig } from '@typedefs/instrument';

const buffer = {
  numberOfChannels: 1, sampleRate: 44100, length: 4, duration: 4 / 44100,
  getChannelData: () => new Float32Array([0, 0.5, -0.5, 0]),
} as unknown as AudioBuffer;

vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({ decodeAudioData: async () => buffer, invalidateInstrument: () => undefined }),
}));
const neural = vi.fn(async (b: AudioBuffer) => ({ buffer: b, dataUrl: 'unused' }));
vi.mock('@utils/audio/NeuralEnhancerWorker', () => ({ runNeuralEnhancement: (b: AudioBuffer) => neural(b) }));
// Chip RAM model: one log of reads and writes, in call order.
const chipLog: { op: 'read' | 'write'; ptr: number; bytes: Uint8Array }[] = [];
vi.mock('@engine/uade/UADEEngine', () => ({
  UADEEngine: {
    hasInstance: () => true,
    getInstance: () => ({
      readMemory: async (ptr: number, length: number) => {
        const bytes = new Uint8Array(length).fill(7);
        chipLog.push({ op: 'read', ptr, bytes });
        return bytes;
      },
      setInstrumentSample: (ptr: number, bytes: Uint8Array) => { chipLog.push({ op: 'write', ptr, bytes }); },
    }),
  },
}));
let encoded = 0;
vi.mock('@utils/audio/SampleProcessing', () => ({ bufferToDataUrl: async () => `data:audio/wav;base64,ENH${++encoded}` }));

import { useEnhanceAllSamplesStore, sampleEligibility } from '../enhanceAllSamples';

const base = { type: 'sample', synthType: 'Sampler', effects: [], volume: 0, pan: 0 };
const sampleRec = (url: string) => ({ url, baseNote: 'C3', detune: 0, loop: false, loopStart: 0, loopEnd: 0, reverse: false, playbackRate: 1 });
const songInstruments = (): InstrumentConfig[] => [
  { ...base, id: 1, name: 'Kick', parameters: { sampleUrl: 'data:A', sampleInfo: { name: 'kick' } }, sample: sampleRec('data:A') },
  { ...base, id: 2, name: 'Pad', parameters: { sampleUrl: 'data:B' } },
  { ...base, id: 3, name: 'UADE', parameters: { sampleUrl: 'data:C' }, sample: sampleRec('data:C'), uadeChipRam: { moduleBase: 0, moduleSize: 0, instrBase: 0, instrSize: 0, sections: {} } },
  { ...base, id: 4, name: 'Synth', synthType: 'TB303', parameters: {} },
] as unknown as InstrumentConfig[];

beforeEach(() => {
  neural.mockClear();
  chipLog.length = 0;
  vi.stubGlobal('fetch', vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(8) })));
  useInstrumentStore.setState({ instruments: songInstruments() });
});

describe('Enhance All Samples', () => {
  it('enhances every eligible sample, skips UADE-only and non-samples, and Off restores originals exactly', async () => {
    const before = structuredClone(useInstrumentStore.getState().instruments);
    expect(before.map(sampleEligibility)).toEqual(['eligible', 'eligible', 'uadeOnly', 'notSample']);

    await useEnhanceAllSamplesStore.getState().setEnabled(true);
    expect(neural).toHaveBeenCalledTimes(2);
    const on = useInstrumentStore.getState().instruments;
    expect(on[0].sample?.url).toMatch(/ENH/);
    expect(on[1].parameters?.sampleUrl).toMatch(/ENH/);
    expect(on[2]).toEqual(before[2]);
    expect(on[3]).toEqual(before[3]);

    await useEnhanceAllSamplesStore.getState().setEnabled(false);
    const off = useInstrumentStore.getState().instruments;
    expect(off[0].sample).toEqual(before[0].sample);
    expect(off[0].parameters).toEqual(before[0].parameters);
    expect(off[1].parameters?.sampleUrl).toBe('data:B');
    expect(off[1].parameters?.sampleInfo).toBeUndefined();
    expect(useEnhanceAllSamplesStore.getState().enabled).toBe(false);
  });

  it('re-enabling reuses the cached result and recomputes only a changed sample', async () => {
    const store = useEnhanceAllSamplesStore.getState();
    await store.setEnabled(true);
    await store.setEnabled(false);
    neural.mockClear();
    await store.setEnabled(true);
    expect(neural).not.toHaveBeenCalled();
    expect(useInstrumentStore.getState().instruments[0].sample?.url).toMatch(/ENH/);
    await store.setEnabled(false);
    useInstrumentStore.getState().updateInstrument(2, { parameters: { sampleUrl: 'data:B2' } });
    await store.setEnabled(true);
    expect(neural).toHaveBeenCalledTimes(1);
  });

  it('writes a chip RAM sample back at its own byte length and Off restores the bytes read before any write', async () => {
    await useEnhanceAllSamplesStore.getState().setEnabled(false); // previous test left it On
    // Enhanced output at 48 kHz is 5.75x the 8-bit chip sample; the write must stay inside the chip sample.
    const long = {
      numberOfChannels: 1, sampleRate: 48000, length: 23, duration: 23 / 48000,
      getChannelData: () => new Float32Array(23).fill(0.5),
    } as unknown as AudioBuffer;
    neural.mockImplementation(async () => ({ buffer: long, dataUrl: 'unused' }));
    const chipSample = (url: string, ptr: number, len?: number) => ({ ...sampleRec(url), uadeSamplePtr: ptr, uadeSampleLength: len });
    useInstrumentStore.setState({ instruments: [
      { ...base, id: 11, name: 'Chip A', parameters: { sampleUrl: 'data:U1' }, sample: chipSample('data:U1', 0x1000, 4), uadeChipRam: { moduleBase: 0, moduleSize: 0, instrBase: 0, instrSize: 0, sections: {} } },
      { ...base, id: 12, name: 'Chip B', parameters: { sampleUrl: 'data:U2' }, sample: chipSample('data:U2', 0x1004, 4), uadeChipRam: { moduleBase: 0, moduleSize: 0, instrBase: 0, instrSize: 0, sections: {} } },
      // Imported before the chip length was recorded: no bound known, so no chip write at all.
      { ...base, id: 13, name: 'Chip C', parameters: { sampleUrl: 'data:U3' }, sample: chipSample('data:U3', 0x1008), uadeChipRam: { moduleBase: 0, moduleSize: 0, instrBase: 0, instrSize: 0, sections: {} } },
    ] as unknown as InstrumentConfig[] });

    await useEnhanceAllSamplesStore.getState().setEnabled(true);
    neural.mockReset();
    neural.mockImplementation(async (b: AudioBuffer) => ({ buffer: b, dataUrl: 'unused' }));
    const writes = chipLog.filter((e) => e.op === 'write');
    expect(writes.map((w) => [w.ptr, w.bytes.length])).toEqual([[0x1000, 4], [0x1004, 4]]);
    expect(Array.from(writes[0].bytes)).toEqual([64, 64, 64, 64]);
    const firstWrite = chipLog.findIndex((e) => e.op === 'write');
    expect(chipLog.slice(0, firstWrite).map((e) => [e.op, e.ptr, e.bytes.length])).toEqual([['read', 0x1000, 4], ['read', 0x1004, 4]]);

    chipLog.length = 0;
    await useEnhanceAllSamplesStore.getState().setEnabled(false);
    expect(chipLog.map((e) => [e.op, e.ptr, Array.from(e.bytes)])).toEqual([['write', 0x1000, [7, 7, 7, 7]], ['write', 0x1004, [7, 7, 7, 7]]]);
  });

  it('a new song load switches it Off and a run still in flight writes nothing into the new song', async () => {
    let release!: () => void;
    neural.mockImplementationOnce(async (b: AudioBuffer) => { await new Promise<void>((r) => { release = r; }); return { buffer: b, dataUrl: 'unused' }; });
    const run = useEnhanceAllSamplesStore.getState().setEnabled(true);
    await vi.waitFor(() => expect(neural).toHaveBeenCalledTimes(1));
    // applySong: the new song's instruments reuse ids 1 and 2.
    useEnhanceAllSamplesStore.getState().resetForNewSong();
    const newSong = songInstruments();
    useInstrumentStore.setState({ instruments: newSong });
    release();
    await run;
    expect(useEnhanceAllSamplesStore.getState().enabled).toBe(false);
    expect(neural).toHaveBeenCalledTimes(1);
    expect(useInstrumentStore.getState().instruments).toEqual(newSong);
  });
});

describe('Enhance All Samples old/new pairing', () => {
  it('keeps each original for the instrument while it plays the enhanced url, and drops it once restored', async () => {
    const { enhanceOriginalFor } = await import('../enhanceAllSamples');
    useEnhanceAllSamplesStore.getState().resetForNewSong();
    useInstrumentStore.setState({ instruments: songInstruments() });
    await useEnhanceAllSamplesStore.getState().setEnabled(true);
    const { compare } = useEnhanceAllSamplesStore.getState();
    const [kick, pad] = useInstrumentStore.getState().instruments;
    expect(enhanceOriginalFor(compare, 1, kick.sample!.url)).toBe(buffer);
    expect(enhanceOriginalFor(compare, 2, pad.parameters!.sampleUrl as string)).toBe(buffer);
    expect(enhanceOriginalFor(compare, 3, 'data:C')).toBeNull();

    await useEnhanceAllSamplesStore.getState().setEnabled(false);
    const restored = useInstrumentStore.getState().instruments[0];
    expect(enhanceOriginalFor(useEnhanceAllSamplesStore.getState().compare, 1, restored.sample!.url)).toBeNull();
    useEnhanceAllSamplesStore.getState().resetForNewSong();
    expect(useEnhanceAllSamplesStore.getState().compare.size).toBe(0);
  });
});
