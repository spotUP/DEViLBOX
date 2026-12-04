/**
 * Importing a .dbi instrument file never takes the id saved in the file: it used to, so the import
 * replaced the instrument already at that id and skipped the format slot limit (MOD: 31). Now a
 * sample instrument takes the lowest empty slot (sampleSlots.takeSampleSlot via addInstrument) or is
 * refused with the slot warning, and a synth in a song without a slot limit gets the next free id.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useInstrumentStore, useFormatStore } from '@/stores';
import { notify } from '@/stores/useNotificationStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import { loadFile } from '../UnifiedFileLoader';

// addInstrument preloads the new instrument in the audio engine; jsdom has no AudioContext.
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({}, { get: () => () => undefined }),
}));

const pcm = () => ({ audioBuffer: new ArrayBuffer(64), url: '', baseNote: 'C4', detune: 0, loop: false,
  loopStart: 0, loopEnd: 0, reverse: false, playbackRate: 1, sampleRate: 8363 });

/** A loaded MOD's 31 slots: the first `filled` hold PCM, the rest are empty Samplers. */
function loadMod(filled: number): void {
  const instruments = Array.from({ length: 31 }, (_, i) => ({
    id: i + 1, name: `slot ${i + 1}`, type: 'sample', synthType: 'Sampler',
    sample: i < filled ? pcm() : undefined,
  })) as unknown as InstrumentConfig[];
  useInstrumentStore.setState({ instruments });
  useFormatStore.setState({ libopenmptFileData: new ArrayBuffer(16), songFormat: 'MOD' } as never);
}

/** A .dbi file whose saved instrument id is 5. */
function dbi(synthType: string): File {
  const instrument = {
    id: 5, name: 'imported', type: synthType === 'Sampler' ? 'sample' : 'synth', synthType,
    sample: synthType === 'Sampler' ? { ...pcm(), audioBuffer: undefined, url: 'data:audio/wav;base64,AAAA' } : undefined,
  };
  return new File([JSON.stringify({ format: 'devilbox-instrument', version: '1', instrument })], 'imported.dbi');
}

afterEach(() => {
  vi.restoreAllMocks();
  useFormatStore.setState({ libopenmptFileData: null, songFormat: null } as never);
});

describe('.dbi import', () => {
  it('leaves the instrument at the saved id alone and takes the lowest empty MOD slot', async () => {
    loadMod(20);
    const before = useInstrumentStore.getState().instruments.slice(0, 20);
    await loadFile(dbi('Sampler'));
    const after = useInstrumentStore.getState().instruments;
    expect(after).toHaveLength(31);
    expect(after.slice(0, 20)).toEqual(before);
    expect(after.find((i) => i.id === 21)).toMatchObject({ name: 'imported', synthType: 'Sampler' });
    expect(useInstrumentStore.getState().currentInstrumentId).toBe(21);
  });

  it('refuses with the slot warning and adds nothing when all 31 MOD slots are full', async () => {
    loadMod(31);
    const warn = vi.spyOn(notify, 'warning');
    const before = useInstrumentStore.getState().instruments;
    const result = await loadFile(dbi('Sampler'));
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/Not enough empty sample slots: 0 free of 31/));
    expect(useInstrumentStore.getState().instruments).toEqual(before);
    expect(result.success).toBe(false);
  });

  it('gives a synth a new id (max + 1) in a song without a slot limit', async () => {
    const instruments = [1, 5].map((id) => ({ id, name: `synth ${id}`, type: 'synth', synthType: 'Synth' })) as unknown as InstrumentConfig[];
    useInstrumentStore.setState({ instruments });
    await loadFile(dbi('Synth'));
    const after = useInstrumentStore.getState().instruments;
    expect(after.find((i) => i.id === 5)!.name).toBe('synth 5');
    expect(after.find((i) => i.name === 'imported')!.id).toBe(6);
  });
});
