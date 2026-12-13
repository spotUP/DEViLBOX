import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('tone', async (orig) => ({ ...(await orig<typeof import('tone')>()), start: vi.fn() }));
vi.mock('@utils/ios-audio-unlock', () => ({ unlockIOSAudio: vi.fn() }));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ init: () => new Promise(() => {}) }) }));

import { ccPlayFrom, ccStartFromBeginning, ccStartFromCursor } from '../ccTransport';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useCheeseCutterStore } from '@stores/useCheeseCutterStore';

beforeEach(() => {
  useTrackerStore.setState({ patternOrder: [0, 1, 2, 3], currentPositionIndex: 2, currentPatternIndex: 2 });
  useTransportStore.setState({ currentRow: 5, isPlaying: false });
});

describe('ccPlayFrom', () => {
  it('F2 (song start) moves the tracker start to position 0 row 0, not the current pattern', () => {
    ccPlayFrom(ccStartFromBeginning());
    expect(useTrackerStore.getState().currentPositionIndex).toBe(0);
    expect(useTransportStore.getState().currentRow).toBe(0);
    expect(useCheeseCutterStore.getState().pendingPlayStart).toEqual({ trk: [0, 0, 0], seq: [0, 0, 0] });
  });

  it('F3 (cursor) starts the tracker at the order cursor and cursor row', () => {
    useCheeseCutterStore.setState({ orderCursor: 1, cursor: { channel: 0, row: 3, column: 0, digit: 0 } });
    ccPlayFrom(ccStartFromCursor());
    expect(useTrackerStore.getState().currentPositionIndex).toBe(1);
    expect(useTransportStore.getState().currentRow).toBe(3);
  });
});
