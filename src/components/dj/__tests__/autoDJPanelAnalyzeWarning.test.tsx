/**
 * The Auto DJ "needs analysis" warning counts the same set trackNeedsAnalysis
 * flags, and opens only from the badge click. A track with only keyConfidenceStale (bpm and loudness present) used
 * to open the warning with "0 of N tracks need analysis".
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen } from '@testing-library/react';
import { DJAutoDJPanel } from '../DJAutoDJPanel';
import { useDJPlaylistStore, type PlaylistTrack } from '@/stores/useDJPlaylistStore';

const track = (name: string, extra: Partial<PlaylistTrack> = {}): Omit<PlaylistTrack, 'id'> => ({
  fileName: `modland:Protracker/Test/${name}.mod`,
  trackName: name,
  format: 'MOD',
  bpm: 125,
  duration: 180,
  addedAt: 0,
  musicalKey: '8A',
  energy: 0.5,
  rmsDb: -14,
  ...extra,
});

let playlistId: string | null = null;

describe('Auto DJ panel - analysis warning count', () => {
  afterEach(() => {
    cleanup();
    if (playlistId) useDJPlaylistStore.getState().deletePlaylist(playlistId);
    playlistId = null;
  });

  it('counts a keyConfidenceStale track (warning says 1, not 0)', () => {
    const store = useDJPlaylistStore.getState();
    playlistId = store.createPlaylist('Analyze warning probe');
    store.addTracks(playlistId, [track('ready one'), track('stale key', { keyConfidenceStale: true }), track('ready two')]);
    store.setActivePlaylist(playlistId);

    render(<DJAutoDJPanel />);
    // The warning opens only from the badge, never by itself.
    expect(screen.queryByTestId('autodj-analyze-warning-count')).toBeNull();
    fireEvent.click(screen.getByTestId('autodj-needs-analysis-badge'));
    expect(screen.getByTestId('autodj-analyze-warning-count').textContent).toBe('1');
  });
});
