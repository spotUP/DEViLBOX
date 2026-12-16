/** Play Song (Right Shift) while playing restarts at row 0 of the current order position. */
import { describe, it, expect, vi } from 'vitest';

const replayer = vi.hoisted(() => ({
  isPlaying: () => true,
  isSuppressNotes: false,
  forcePosition: vi.fn(),
}));
vi.mock('@engine/TrackerReplayer', () => ({ getTrackerReplayer: () => replayer }));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));
vi.mock('@engine/TrackerScratchController', () => ({ getTrackerScratchController: () => ({}) }));
vi.mock('@utils/ios-audio-unlock', () => ({ unlockIOSAudio: vi.fn() }));
vi.mock('tone', async (orig) => ({ ...(await orig<object>()), start: vi.fn() }));

import { playSong } from '../transport';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useCursorStore } from '@stores/useCursorStore';

describe('playSong while playing', () => {
  it('restarts at row 0 of the current order position, ignoring the cursor row', () => {
    useTrackerStore.setState({ currentPositionIndex: 3 });
    const cursor = useCursorStore.getState().cursor;
    useCursorStore.setState({ cursor: { ...cursor, rowIndex: 20 } });
    try {
      expect(playSong()).toBe(true);
      expect(replayer.forcePosition).toHaveBeenCalledWith(3, 0);
    } finally {
      useCursorStore.setState({ cursor });
    }
  });
});
