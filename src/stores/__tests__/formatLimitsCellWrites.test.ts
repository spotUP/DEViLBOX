/**
 * Plan 2026-12-06 format-relevant UI, FRU-PL3-c: every cell writer goes through
 * the same format limits as keyboard entry. Single writes (MCP set_cell, context
 * menu, mobile) pass store setCell; bulk edits (paste, interpolate, fill, ...)
 * pass the refuseUnstorableCells post-pass. A MOD song has no volume column and
 * 31 instruments.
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

import { useTrackerStore } from '../useTrackerStore';
import { useCursorStore } from '../useCursorStore';
import { useFormatStore } from '../useFormatStore';
import { useNotificationStore } from '../useNotificationStore';
import { resetStore } from './_harness';
import type { BlockSelection } from '@typedefs/tracker';

const cell = (ch: number, row: number) => {
  const st = useTrackerStore.getState();
  return st.patterns[st.currentPatternIndex].channels[ch].rows[row];
};
const warnings = () => useNotificationStore.getState().notifications.length;

describe('MOD song: cell writers outside the keyboard obey the format limits', () => {
  beforeEach(() => {
    resetStore(useTrackerStore);
    resetStore(useFormatStore);
    useFormatStore.setState({ activeFormatId: 'mod' });
  });

  it('store setCell (MCP set_cell, context menu) refuses the volume column and clamps the instrument', () => {
    const before = warnings();
    useTrackerStore.getState().setCell(0, 0, { note: 25, instrument: 200, volume: 0x30 });
    expect(cell(0, 0).note).toBe(25);
    expect(cell(0, 0).instrument).toBe(31);
    expect(cell(0, 0).volume).toBe(0);
    expect(warnings()).toBe(before + 1);
  });

  it('interpolate over the volume column writes nothing on a MOD and warns once', () => {
    const selection: BlockSelection = {
      startChannel: 0, endChannel: 0, startRow: 0, endRow: 7,
      startColumn: 'volume', endColumn: 'volume', columnTypes: ['volume'],
    };
    useCursorStore.setState({ selection });
    const before = warnings();
    useTrackerStore.getState().interpolateSelection('volume', 0x10, 0x40);
    for (let r = 0; r <= 7; r++) expect(cell(0, r).volume).toBe(0);
    expect(warnings()).toBe(before + 1);
  });
});
