/**
 * Loading a song replaces the store's patterns and order. Both must land in
 * one store update: the OpenMPT structure sync reacts to the change, and a
 * split update showed it the new song's patterns with the previous song's
 * order. It wrote that stale order into the freshly adopted module and marked
 * the unedited song edited, so play serialized the module instead of playing
 * the original file bytes (measured 2026-12-04: XM then MOD, hasEdits true).
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => { throw new Error('no audio'); },
  peekTrackerReplayer: () => null,
}));

// A fake soundlib module: the order list and pattern rows the structure sync reads.
const mod = { channels: 4, rows: [] as number[], orders: [] as number[] };
vi.mock('@lib/import/wasm/OpenMPTSoundlib', () => ({
  DSP_EFFECT_MARKER: 0xff,
  getNumChannels: async () => mod.channels,
  setNumChannels: async (n: number) => { mod.channels = n; },
  getNumPatterns: async () => mod.rows.length,
  setNumPatterns: async (n: number) => { mod.rows.length = n; },
  getPatternNumRows: async (i: number) => mod.rows[i] ?? 0,
  addPattern: async (rows: number) => mod.rows.push(rows) - 1,
  resizePattern: async (i: number, rows: number) => { mod.rows[i] = rows; },
  getOrderPattern: async (i: number) => mod.orders[i] ?? -1,
  setOrderPattern: async (i: number, p: number) => { mod.orders[i] = p; },
  getNumOrders: async () => mod.orders.length,
  setNumOrders: async (n: number) => { mod.orders.length = n; },
  setPatternCell: vi.fn(async () => true),
}));
vi.mock('@engine/libopenmpt/LibopenmptEngine', () => ({ LibopenmptEngine: { hasInstance: () => false } }));

import { useTrackerStore, createEmptyPattern } from '../useTrackerStore';
import '../useCursorStore'; // registers itself; loadPatterns resets the cursor
import * as bridge from '@engine/libopenmpt/OpenMPTEditBridge';

const patterns = (prefix: string, n: number) =>
  Array.from({ length: n }, (_, i) => ({ ...createEmptyPattern(64, 4), id: `${prefix}${i}` }));

/** What adoptOpenMPTModule does: load the song's module, then mark the bridge on it. */
function adopt(ids: string[], order: number[]): void {
  mod.channels = 4;
  mod.rows = ids.map(() => 64);
  mod.orders = [...order];
  bridge.markLoaded('mod', new ArrayBuffer(8), ids);
}

const settle = () => new Promise<void>((r) => setTimeout(r, 0));

describe('a song switch leaves the new song unedited', () => {
  it('keeps hasEdits false after a load, and a real cell edit still sets it', async () => {
    const st = useTrackerStore.getState;
    // Song A is loaded and adopted.
    const a = patterns('a', 2);
    adopt(a.map(p => p.id), [0, 1]);
    st().loadPatterns(a, [0, 1]);
    await settle();
    // Song B is parsed (adopted), then applied to the store with its own order.
    const b = patterns('b', 3);
    adopt(b.map(p => p.id), [2, 0, 1]);
    st().loadPatterns(b, [2, 0, 1]);
    await settle();
    await bridge.flush();
    expect(st().patternOrder).toEqual([2, 0, 1]);
    expect(mod.orders).toEqual([2, 0, 1]);
    expect(bridge.hasEdits()).toBe(false);

    // A user edit must still mark the module edited, so it reaches playback.
    st().setCell(0, 0, { note: 49, instrument: 1 }, 0);
    await settle();
    await bridge.flush();
    expect(bridge.hasEdits()).toBe(true);
    bridge.reset();
  });
});
