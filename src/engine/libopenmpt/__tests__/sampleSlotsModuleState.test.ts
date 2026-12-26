/**
 * The sample slot allocator answers from the loaded module, not only from the store:
 * - an XM/IT module with instruments has its format's instrument limit, and a new sample takes an
 *   empty instrument, an unnamed one first (a name there is song text);
 * - deleting a sample instrument empties its module slot (osl_clear_instrument), so the next new
 *   sample takes that slot at once.
 * And an id-0 add never replaces instrument 1 when all 128 ids are used.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useInstrumentStore, useFormatStore } from '@/stores';
import { notify } from '@/stores/useNotificationStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import * as Bridge from '../OpenMPTEditBridge';
import { sampleSlotLimit, sampleSlotLimitNow, takeSampleSlot } from '../sampleSlots';
import { createDefaultTB303Instrument } from '@lib/instrumentFactory';
import * as osl from '@lib/import/wasm/OpenMPTSoundlib';

vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({}, { get: () => () => undefined }),
}));

// Automock, not a factory: vitest skips a factory mock while another import of the same module from
// the same importer is in flight, and a delete imports the soundlib twice at once in the bridge
// (sampler sync + slot clear), so the second import got the real module.
vi.mock('@lib/import/wasm/OpenMPTSoundlib');
const mod = { numInstruments: 0, sampleLengths: [] as number[] };
beforeEach(() => {
  vi.mocked(osl.getModuleInfo).mockImplementation(async () => ({ numInstruments: mod.numInstruments, numSamples: mod.sampleLengths.length }) as never);
  vi.mocked(osl.getSampleInfo).mockImplementation(async (i: number) => ({ name: '', length: mod.sampleLengths[i - 1] ?? 0 }) as never);
  // The store's sampler sync asks for the slot here; the sample write itself is not under test.
  vi.mocked(osl.ensureInstrument).mockImplementation(async () => 0);
  vi.mocked(osl.instrumentHasAudio).mockImplementation(async (i: number) => (mod.sampleLengths[i - 1] ?? 0) > 0);
  vi.mocked(osl.clearInstrument).mockClear().mockImplementation(async (i: number) => { mod.sampleLengths[i - 1] = 0; return true; });
});

/** A 16-bit mono WAV of ten frames: the bridge asks for a slot only for audio it can read. */
function wav(): ArrayBuffer {
  const v = new DataView(new ArrayBuffer(64));
  [0x52494646, 56, 0x57415645, 0x666d7420, 16, 0x00010001, 8363, 16726, 0x00100002, 0x64617461, 20]
    .forEach((x, i) => v.setUint32(i * 4, x, ![0, 2, 3, 9].includes(i)));
  return v.buffer;
}
const pcm = () => ({ audioBuffer: wav(), url: '', baseNote: 'C4', detune: 0, loop: false,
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
    ['XM', 2, 128], ['IT', 2, 99], ['XM', 0, 128], ['IT', 0, 99], ['S3M', 0, 99], ['MOD', 0, 31],
  ])('%s with %i instruments: limit %i', async (format, numInstruments, limit) => {
    await load(format as string, 4, 2, numInstruments as number);
    expect(sampleSlotLimitNow()).toBe(limit);
  });

  it('an id-0 sample add in an XM with instruments takes an unnamed empty instrument before a named one', async () => {
    await load('XM', 4, 2, 4);
    useInstrumentStore.setState((s) => ({ instruments: s.instruments.map((i) => (i.id === 4 ? { ...i, name: '' } : i)) }));
    const id = useInstrumentStore.getState().addInstrument({ id: 0, name: 'new', type: 'sample', synthType: 'Sampler', sample: pcm() } as unknown as InstrumentConfig);
    expect(id).toBe(4);
  });
});

describe('empty slot = empty in the module', () => {
  it('a deleted sample frees its slot in the module, and the next new sample takes it', async () => {
    await load('MOD', 31, 5);
    useInstrumentStore.getState().deleteInstrument(3);
    expect(takeSampleSlot(useInstrumentStore.getState().instruments)).toBe(3);
    const id = useInstrumentStore.getState().addInstrument({ id: 0, name: 'new', type: 'sample', synthType: 'Sampler', sample: pcm() } as unknown as InstrumentConfig);
    expect(id).toBe(3);
    // The module slot is empty before the new sample's write asks for it, and no other slot is touched.
    const lengthAtWrite = new Promise<number>((resolve) => {
      vi.mocked(osl.ensureInstrument).mockImplementation(async (i: number) => { if (i === 3) resolve(mod.sampleLengths[2]); return 0; });
    });
    expect(await lengthAtWrite).toBe(0);
    expect(mod.sampleLengths).toEqual([64, 64, 0, 64, 64, ...Array(26).fill(0)]);
    expect(vi.mocked(osl.clearInstrument).mock.calls).toEqual([[3]]);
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
