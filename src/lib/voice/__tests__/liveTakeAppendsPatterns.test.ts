/**
 * VNR-18 (owner decision "Append patterns"): a live Hum to Pattern take that
 * runs past the last row of its pattern adds patterns and order entries during
 * the take, the editor follows, and ending the take removes them again.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@/engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => new Proxy({ stop: () => undefined, hasReplacedInstruments: false, replacedInstrumentIds: [] }, {
    get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined),
  }),
  peekTrackerReplayer: () => null,
}));
vi.mock('@engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => {
  const state = new Proxy({}, { get: () => () => Promise.resolve() });
  return { useInstrumentTypeStore: { getState: () => state } };
});

import { useTrackerStore } from '@/stores/useTrackerStore';
import { resetStore } from '@/stores/__tests__/_harness';
import { applyLiveWrites, endLiveTake, growLiveTake, liveCellWrites, startLiveTake } from '../liveWrite';
import { takeRowsNeeded } from '../writeToPattern';
import type { QuantisedNote } from '../quantise';

const note = (row: number, midi: number): QuantisedNote => ({ row, midi, lengthRows: 2, velocity: 100 } as QuantisedNote);

describe('live take past the pattern end', () => {
  beforeEach(() => resetStore(useTrackerStore));

  it('appends patterns while the take runs and removes them when it ends', () => {
    const store = useTrackerStore.getState();
    const length = store.patterns[0].length;
    const patternsBefore = store.patterns.length;
    const orderBefore = [...store.patternOrder];
    const take = startLiveTake(0);
    const written = new Map<number, number>();
    // One note in the start pattern, one two patterns on
    const rows = [note(0, 60), note(length * 2 + 3, 64)];
    const spanEnd = growLiveTake(take, takeRowsNeeded(rows));
    applyLiveWrites(take, liveCellWrites(rows, { channelIndex: 0, startRow: 0, instrumentId: 1 }, spanEnd, written), 0, written);

    const during = useTrackerStore.getState();
    expect(during.patterns.length).toBe(patternsBefore + 2);
    expect(during.patternOrder.length).toBe(orderBefore.length + 2);
    const last = during.patternOrder[during.patternOrder.length - 1];
    expect(during.patterns[last].channels[0].rows[3].note).toBeGreaterThan(0);
    expect(during.patterns[0].channels[0].rows[0].note).toBeGreaterThan(0);
    // The editor followed the take into its last pattern
    expect(during.currentPatternIndex).toBe(last);

    endLiveTake(take);
    const after = useTrackerStore.getState();
    expect(after.patterns.length).toBe(patternsBefore);
    expect(after.patternOrder).toEqual(orderBefore);
    expect(after.currentPositionIndex).toBe(0);
  });
});
