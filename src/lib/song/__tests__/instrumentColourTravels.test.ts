/**
 * The per-instrument colour override (InstrumentConfig.color) is part of the instrument config, so it travels inside
 * a saved project (serializeProjectToBlob) and comes back on load (loadProjectFromObject). An instrument without the
 * field loads with none, and "Reset to category colour" (color: undefined) removes it from the next save.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/engine/ToneEngine', () => {
  const engine = {
    releaseAll: vi.fn(), disposeAllInstruments: vi.fn(), preloadInstruments: vi.fn(async () => {}),
    invalidateInstrument: vi.fn(), setBPM: vi.fn(), ensureInstrumentReady: vi.fn(), updateInstrument: vi.fn(),
  };
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })), markKnownSource: vi.fn(), isKnownSource: () => true }));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));
vi.mock('@/stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));

vi.stubGlobal('Worker', class { onmessage = null; postMessage(): void {} terminate(): void {} addEventListener(): void {} });

import { setDevilboxAudioContext } from '@/utils/audio-context';

setDevilboxAudioContext({ sampleRate: 44100, currentTime: 0 } as unknown as AudioContext);

interface SavedProject { instruments: Array<{ id: number; color?: string }> }

describe('an instrument colour override travels inside a saved song', { timeout: 120000 }, () => {
  it('is saved, restored on load, absent where never set, and gone after a reset', async () => {
    const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
    const { serializeProjectToBlob, loadProjectFromObject } = await import('@hooks/useProjectPersistence');
    const { decompressProject } = await import('@/lib/projectCompression');
    const save = async (): Promise<SavedProject> =>
      JSON.parse(decompressProject(await serializeProjectToBlob().arrayBuffer())) as SavedProject;
    const colourOf = (id: number): string | undefined =>
      useInstrumentStore.getState().instruments.find((i) => i.id === id)?.color;

    useInstrumentStore.getState().loadInstruments([
      { id: 1, name: 'Painted', type: 'synth', synthType: 'Synth', effects: [], volume: -8, pan: 0 },
      { id: 2, name: 'Plain', type: 'synth', synthType: 'Synth', effects: [], volume: -8, pan: 0 },
    ] as never, { skipPreload: true });
    await Promise.resolve();
    useInstrumentStore.getState().updateInstrument(1, { color: '#ff8800' });

    const saved = await save();
    expect(saved.instruments.find((i) => i.id === 1)?.color).toBe('#ff8800');
    expect(saved.instruments.find((i) => i.id === 2)).not.toHaveProperty('color');

    useInstrumentStore.getState().loadInstruments([], { skipPreload: true });
    await Promise.resolve();
    expect(await loadProjectFromObject(structuredClone(saved))).toBe(true);
    await Promise.resolve();
    expect(colourOf(1)).toBe('#ff8800');
    expect(colourOf(2)).toBeUndefined();

    useInstrumentStore.getState().updateInstrument(1, { color: undefined });
    expect(colourOf(1)).toBeUndefined();
    expect((await save()).instruments.find((i) => i.id === 1)?.color).toBeUndefined();
  });
});
