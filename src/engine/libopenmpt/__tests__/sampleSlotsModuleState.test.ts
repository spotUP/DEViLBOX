/**
 * The sample slot allocator answers from the loaded module, not only from the store:
 * - an XM/IT/MPTM module with instruments takes no new sample (soundlib osl_ensure_sample_slot
 *   refuses every slot), also in the synchronous limit used by addInstrument / cloneInstrument;
 * - a slot whose instrument was deleted from the store still holds its sample in the module (the
 *   edit bridge then skips the write silently), so it is not offered as empty.
 * And an id-0 add never replaces instrument 1 when all 128 ids are used.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useInstrumentStore, useFormatStore } from '@/stores';
import { notify } from '@/stores/useNotificationStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import * as Bridge from '../OpenMPTEditBridge';
import { sampleSlotLimit, sampleSlotLimitNow, takeSampleSlot } from '../sampleSlots';
import { createDefaultTB303Instrument } from '@lib/instrumentFactory';

vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({}, { get: () => () => undefined }),
}));

const mod = vi.hoisted(() => ({ numInstruments: 0, sampleLengths: [] as number[] }));
vi.mock('@lib/import/wasm/OpenMPTSoundlib', () => ({
  getModuleInfo: async () => ({ numInstruments: mod.numInstruments, numSamples: mod.sampleLengths.length }),
  getSampleInfo: async (i: number) => ({ name: '', length: mod.sampleLengths[i - 1] ?? 0 }),
  // The store's sampler sync writes through these; the module itself is not under test here.
  ensureSampleSlot: async () => false,
  setSampleData: async () => undefined,
}));

const pcm = () => ({ audioBuffer: new ArrayBuffer(64), url: '', baseNote: 'C4', detune: 0, loop: false,
  loopStart: 0, loopEnd: 0, reverse: false, playbackRate: 1, sampleRate: 8363 });

/** A loaded module of `format` whose first `filled` of `slots` samples hold PCM, in store and module. */
async function load(format: string, slots: number, filled: number, numInstruments = 0): Promise<void> {
  mod.numInstruments = numInstruments;
  mod.sampleLengths = Array.from({ length: slots }, (_, i) => (i < filled ? 64 : 0));
  const instruments = Array.from({ length: slots }, (_, i) => ({
    id: i + 1, name: `slot ${i + 1}`, type: 'sample', synthType: 'Sampler', sample: i < filled ? pcm() : undefined,
  })) as unknown as InstrumentConfig[];
  useInstrumentStore.setState({ instruments });
  useFormatStore.setState({ libopenmptFileData: new ArrayBuffer(16), songFormat: format } as never);
  Bridge.markLoaded(format === 'XM' ? 'xm' : format === 'MOD' ? 'mod' : format === 'S3M' ? 's3m' : 'it');
  await sampleSlotLimit();
}

afterEach(() => {
  vi.restoreAllMocks();
  Bridge.reset();
  useFormatStore.setState({ libopenmptFileData: null, songFormat: null } as never);
});

describe('synchronous slot limit sees XM/IT instruments', () => {
  it.each([
    ['XM', 2, 0], ['IT', 2, 0], ['XM', 0, 128], ['IT', 0, 99], ['S3M', 0, 99], ['MOD', 0, 31],
  ])('%s with %i instruments: limit %i', async (format, numInstruments, limit) => {
    await load(format as string, 4, 2, numInstruments as number);
    expect(sampleSlotLimitNow()).toBe(limit);
  });

  it('refuses an id-0 sample add in an XM with instruments, adds nothing', async () => {
    await load('XM', 4, 2, 3);
    const warn = vi.spyOn(notify, 'warning');
    const before = useInstrumentStore.getState().instruments;
    const id = useInstrumentStore.getState().addInstrument({ id: 0, name: 'new', type: 'sample', synthType: 'Sampler', sample: pcm() } as unknown as InstrumentConfig);
    expect(id).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/keeps its samples inside its instruments/));
    expect(useInstrumentStore.getState().instruments).toEqual(before);
  });
});

describe('empty slot = empty in the module', () => {
  it('does not offer a slot whose instrument was deleted but whose module sample remains', async () => {
    await load('MOD', 31, 5);
    useInstrumentStore.getState().deleteInstrument(3);
    expect(takeSampleSlot(useInstrumentStore.getState().instruments)).toBe(6);
  });
});

describe('id-0 add with all 128 ids used', () => {
  const full = () => useInstrumentStore.setState({
    instruments: Array.from({ length: 128 }, (_, i) => ({ id: i + 1, name: `synth ${i + 1}`, type: 'synth', synthType: 'Synth' })) as unknown as InstrumentConfig[],
  });

  it('refuses with a warning and leaves instrument 1 alone', () => {
    full();
    const warn = vi.spyOn(notify, 'warning');
    const id = useInstrumentStore.getState().addInstrument({ id: 0, name: 'new', type: 'synth', synthType: 'Synth' } as unknown as InstrumentConfig);
    expect(id).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/Not enough empty instrument slots/));
    expect(useInstrumentStore.getState().instruments[0].name).toBe('synth 1');
  });

  it('a default TB-303 added to a full song replaces nothing', () => {
    full();
    vi.spyOn(notify, 'warning');
    useInstrumentStore.getState().addInstrument(createDefaultTB303Instrument());
    expect(useInstrumentStore.getState().instruments[0]).toMatchObject({ name: 'synth 1', synthType: 'Synth' });
  });

  it('createInstrument and cloneInstrument refuse with -1', () => {
    full();
    vi.spyOn(notify, 'warning');
    expect(useInstrumentStore.getState().createInstrument({ synthType: 'Synth' } as never)).toBe(-1);
    expect(useInstrumentStore.getState().cloneInstrument(5)).toBe(-1);
    expect(useInstrumentStore.getState().instruments).toHaveLength(128);
  });
});
