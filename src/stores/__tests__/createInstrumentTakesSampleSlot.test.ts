/**
 * Symptom: loading a wav into a new MOD song (31 empty sample slots) made the sample instrument
 * id 32 (loadAudioSample -> createInstrument took the next id past the slots), so it was silent in
 * the song and lost on save. Now a sample instrument in a song with a slot limit takes the lowest
 * empty slot (sampleSlots.takeSampleSlot via addInstrument), or is refused with the slot notice.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useInstrumentStore, useFormatStore } from '@/stores';
import { notify } from '@/stores/useNotificationStore';
import type { InstrumentConfig } from '@typedefs/instrument';

vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({}, { get: () => () => undefined }),
}));

const pcm = () => ({ audioBuffer: new ArrayBuffer(64), url: '', baseNote: 'C4', detune: 0, loop: false,
  loopStart: 0, loopEnd: 0, reverse: false, playbackRate: 1, sampleRate: 8363 });

/** 31 slots, the first `filled` hold PCM; `mod`: a loaded MOD (slot limit 31) or a song without a limit. */
function song(filled: number, mod: boolean): void {
  useInstrumentStore.setState({ instruments: Array.from({ length: 31 }, (_, i) => ({
    id: i + 1, name: '', type: 'sample', synthType: 'Sampler', sample: i < filled ? pcm() : undefined,
  })) as unknown as InstrumentConfig[] });
  useFormatStore.setState({ libopenmptFileData: mod ? new ArrayBuffer(16) : null, songFormat: mod ? 'MOD' : null } as never);
}

const wav = { name: 'loop', synthType: 'Sampler' as const, sample: pcm() };

afterEach(() => {
  vi.restoreAllMocks();
  useFormatStore.setState({ libopenmptFileData: null, songFormat: null } as never);
});

describe('createInstrument of a sample', () => {
  it('without a slot limit takes the next id (32), the old path for every song', () => {
    song(0, false);
    expect(useInstrumentStore.getState().createInstrument(wav)).toBe(32);
  });

  it('in a new MOD song takes the lowest empty slot, not id 32', () => {
    song(0, true);
    const id = useInstrumentStore.getState().createInstrument(wav);
    expect(id).toBe(1);
    const instruments = useInstrumentStore.getState().instruments;
    expect(instruments).toHaveLength(31);
    expect(instruments.find((i) => i.id === 1)?.sample?.audioBuffer?.byteLength).toBe(64);
  });

  it('in a full MOD song is refused with the slot notice and adds nothing', () => {
    song(31, true);
    const warn = vi.spyOn(notify, 'warning');
    expect(useInstrumentStore.getState().createInstrument(wav)).toBe(-1);
    expect(useInstrumentStore.getState().instruments).toHaveLength(31);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('0 free of 31'));
  });
});
