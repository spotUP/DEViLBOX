/** Song info redrew 3 times on a SID load: the outgoing song's genre outlived the unload until the new bytes landed. */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({ releaseAll: vi.fn() }) }));
vi.mock('@/lib/uprough/auditionPlayer', () => ({ stopAudition: vi.fn() }));
vi.mock('@/engine/replayer/NativeEngineRouting', () => ({ releaseEngineSubscriptions: vi.fn() }));
vi.mock('@/engine/TrackerReplayer', () => ({ getTrackerReplayer: () => ({ stop: vi.fn(), releaseSong: vi.fn() }) }));
vi.mock('@/lib/import/AdPlugPlayer', () => ({ getAdPlugPlayer: () => ({ stop: vi.fn() }) }));

import { useFormatStore } from '@/stores/useFormatStore';
import { useTrackerAnalysisStore, selectGenre, type FullAnalysisResult } from '@/stores/useTrackerAnalysisStore';
import { unloadSong } from '../songLifecycle';

describe('unloadSong', () => {
  it('clears the song genre in the same tick as the SID header info', () => {
    useTrackerAnalysisStore.setState({ currentAnalysis: { genre: { primary: 'Electronic', subgenre: 'Techno' } } as unknown as FullAnalysisResult, currentFileHash: 'old' });
    useFormatStore.getState().setSongSourceKey('modland:old.sid');
    const done = unloadSong(); // synchronous part only: one render must see both cleared
    expect(useFormatStore.getState().songSourceKey).toBeNull();
    expect(selectGenre(useTrackerAnalysisStore.getState())).toBeNull();
    return done;
  });
});
