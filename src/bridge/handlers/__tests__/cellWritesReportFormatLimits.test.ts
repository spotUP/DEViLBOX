/**
 * An MCP cell write the song's format cannot store answers with what happened,
 * never a bare `{ ok: true }`: a MOD has no volume column and 31 instruments, so
 * set_cell names the refused volume and the clamped instrument (FRU-SLIM-LEFTOVERS).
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

import { setCell, setCells, fillRange } from '../writeHandlers';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useFormatStore } from '@/stores/useFormatStore';
import { resetStore } from '@/stores/__tests__/_harness';

describe('MCP cell writes on a MOD report the format limits', () => {
  beforeEach(() => {
    resetStore(useTrackerStore);
    resetStore(useFormatStore);
    useFormatStore.setState({ activeFormatId: 'mod' });
  });

  it('set_cell names the refused volume and the clamped instrument', () => {
    const r = setCell({ channel: 0, row: 0, note: 'C-3', instrument: 200, volume: 0x30 });
    expect(r.ok).toBe(true);
    expect(r.refused).toEqual(['volume']);
    expect(r.clamped).toEqual({ instrument: 31 });
    expect(String(r.warning)).toContain('volume column');
    expect(r.written).toBeUndefined();
  });

  it('set_cell with only a refused field says nothing was written', () => {
    const r = setCell({ channel: 0, row: 0, volume: 0x30 });
    expect(r.written).toBe(false);
    expect(r.refused).toEqual(['volume']);
  });

  it('a write the format stores as sent carries no limit fields', () => {
    expect(setCell({ channel: 0, row: 0, note: 'C-3', instrument: 1 })).toEqual({ ok: true });
  });

  it('set_cells and fill_range list each limited cell', () => {
    const many = setCells({ cells: [{ channel: 0, row: 0, note: 'C-3' }, { channel: 1, row: 2, volume: 0x20 }] });
    expect(many.count).toBe(2);
    expect(many.limited).toEqual([expect.objectContaining({ channel: 1, row: 2, refused: ['volume'], written: false })]);
    const fill = fillRange({ channel: 0, startRow: 0, endRow: 3, instrument: 99 });
    expect((fill.limited as unknown[]).length).toBe(4);
    expect(fill.warning).toBeUndefined();
  });

  it('an XM keeps the volume column: no report', () => {
    useFormatStore.setState({ activeFormatId: 'xm' });
    expect(setCell({ channel: 0, row: 0, note: 'C-3', volume: 0x30 })).toEqual({ ok: true });
  });
});
