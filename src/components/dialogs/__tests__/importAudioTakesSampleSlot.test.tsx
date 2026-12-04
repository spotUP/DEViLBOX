/**
 * Import Audio Sample adds its Sampler through the shared slot rule (sampleSlots.takeSampleSlot via
 * addInstrument): in a loaded MOD it takes the lowest empty slot, and with all 31 slots full nothing
 * is created and the user is warned. It used to pick `Date.now() % 128 || 1`, which overwrote
 * whatever instrument sat at that id and could land past the MOD limit.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { useInstrumentStore, useFormatStore } from '@/stores';
import { notify } from '@/stores/useNotificationStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import { ImportAudioDialog } from '../ImportAudioDialog';

// addInstrument preloads the new sample in the audio engine; jsdom has no AudioContext.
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

async function importWav(): Promise<void> {
  const file = new File([new Uint8Array(64)], 'kick.wav', { type: 'audio/wav' });
  const onClose = vi.fn();
  render(<ImportAudioDialog isOpen onClose={onClose} initialFile={file} />);
  const add = (await screen.findByText('Add to Instruments')).closest('button')!;
  await waitFor(() => expect(add.disabled).toBe(false));
  fireEvent.click(add);
  await waitFor(() => expect(onClose).toHaveBeenCalled());
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useFormatStore.setState({ libopenmptFileData: null, songFormat: null } as never);
});

describe('Import Audio Sample in a loaded MOD', () => {
  it('takes the lowest empty slot and leaves filled slots alone', async () => {
    loadMod(29);
    const before = useInstrumentStore.getState().instruments.slice(0, 29).map((i) => i.sample?.audioBuffer);
    await importWav();
    const after = useInstrumentStore.getState().instruments;
    expect(after).toHaveLength(31);
    expect(after.find((i) => i.id === 30)).toMatchObject({ name: 'kick', synthType: 'Sampler' });
    expect(after.find((i) => i.id === 30)!.sample!.audioBuffer!.byteLength).toBe(64);
    expect(after.find((i) => i.id === 31)!.sample).toBeUndefined();
    expect(after.slice(0, 29).map((i) => i.sample?.audioBuffer)).toEqual(before);
  });

  it('refuses with a warning when all 31 slots hold samples', async () => {
    loadMod(31);
    const warn = vi.spyOn(notify, 'warning');
    const before = useInstrumentStore.getState().instruments;
    await importWav();
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/Not enough empty sample slots: 0 free of 31/));
    expect(useInstrumentStore.getState().instruments).toEqual(before);
  });
});
