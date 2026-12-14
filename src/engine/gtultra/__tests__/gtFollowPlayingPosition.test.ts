/**
 * Owner bug 2026-12-14: while a GoatTracker song played, the position counter stayed at 0.
 * The counter reads the tracker store's currentPositionIndex; the GT/SF2/CheeseCutter
 * follower must move the position, not only the pattern.
 */
import { describe, it, expect } from 'vitest';
import { followPlayingPosition, setProjectedPatterns } from '../gtTrackerProjection';
import { useTrackerStore, createEmptyPattern } from '@/stores/useTrackerStore';
import { useFormatStore } from '@/stores/useFormatStore';

describe('GoatTracker playing position', () => {
  it('advances the position counter when the song moves to the next order position', async () => {
    useFormatStore.getState().setEditorMode('goattracker');
    await setProjectedPatterns([createEmptyPattern(32, 3), createEmptyPattern(32, 3), createEmptyPattern(32, 3)]);
    useTrackerStore.setState({ currentPositionIndex: 0, currentPatternIndex: 0 });

    await followPlayingPosition('goattracker', 2);
    expect(useTrackerStore.getState().currentPositionIndex).toBe(2);
    expect(useTrackerStore.getState().currentPatternIndex).toBe(2);
  });

  it('leaves the position alone when another editor is active', async () => {
    useFormatStore.getState().setEditorMode('classic');
    useTrackerStore.setState({ currentPositionIndex: 0 });
    await followPlayingPosition('goattracker', 1);
    expect(useTrackerStore.getState().currentPositionIndex).toBe(0);
  });
});
