/** MCP select_range selects the block it was asked for, in whole cells (it used to select one cell and answer ok). */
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

import { selectRange, copySelection } from '../writeHandlers';
import { getSelection } from '../readHandlers';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useCursorStore } from '@/stores/useCursorStore';
import { resetStore } from '@/stores/__tests__/_harness';

describe('select_range', () => {
  beforeEach(() => {
    resetStore(useTrackerStore);
    resetStore(useCursorStore);
  });

  it('selects a block of rows and channels, and copy_selection takes all of it', () => {
    const block = { startChannel: 1, startRow: 4, endChannel: 2, endRow: 11 };
    expect(selectRange(block)).toEqual({ ok: true, ...block });
    expect(getSelection()).toMatchObject({ hasSelection: true, ...block });
    expect(copySelection()).toEqual({ ok: true, channels: 2, rows: 8 });
  });

  it('selects whole cells in one channel, whatever column the cursor is on', () => {
    useCursorStore.getState().moveCursorToColumn('volume');
    selectRange({ startChannel: 0, startRow: 0, endChannel: 0, endRow: 3 });
    const { selection } = useCursorStore.getState();
    expect(selection).toMatchObject({ startRow: 0, endRow: 3 });
    expect(selection!.columnTypes).toEqual(expect.arrayContaining(['note', 'instrument', 'volume', 'effTyp', 'effParam']));
  });

  it('refuses a block the pattern does not have and leaves the selection alone', () => {
    const block = { startChannel: 0, startRow: 0, endChannel: 0, endRow: 3 };
    selectRange(block);
    expect(selectRange({ ...block, endRow: 5000 })).toHaveProperty('error');
    expect(selectRange({ ...block, endChannel: 500 })).toHaveProperty('error');
    expect(getSelection()).toMatchObject(block);
  });
});
