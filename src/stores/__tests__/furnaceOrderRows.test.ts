import { describe, it, expect } from 'vitest';
import { useTrackerStore } from '../useTrackerStore';
import { useFormatStore } from '../useFormatStore';
import { useHistoryStore } from '../useHistoryStore';
import type { FurnaceNativeData } from '@/types/tracker';

function load(orders: number[][]) {
  const native = { activeSubsong: 0, subsongs: [{ orders, ordersLen: orders[0].length }] } as unknown as FurnaceNativeData;
  useFormatStore.setState({ furnaceNative: native });
  useTrackerStore.setState({ patternOrder: orders[0].map((_, i) => i % useTrackerStore.getState().patterns.length) });
}

describe('Furnace order row insert/delete', () => {
  it('inserts a copy below and deletes, keeping the editor song positions in step', () => {
    load([[0, 1], [2, 3]]);
    useFormatStore.getState().insertFurnaceOrderRow(0);
    let sub = useFormatStore.getState().furnaceNative!.subsongs[0];
    expect(sub.orders).toEqual([[0, 0, 1], [2, 2, 3]]);
    expect(sub.ordersLen).toBe(3);
    expect(useTrackerStore.getState().patternOrder.length).toBe(3);

    useFormatStore.getState().deleteFurnaceOrderRow(2);
    sub = useFormatStore.getState().furnaceNative!.subsongs[0];
    expect(sub.orders).toEqual([[0, 0], [2, 2]]);
    expect(sub.ordersLen).toBe(2);
    expect(useTrackerStore.getState().patternOrder.length).toBe(2);
  });

  it('undo and redo move the order matrix with the song positions, and keep a later matrix edit', () => {
    load([[0, 1], [2, 3]]);
    useHistoryStore.getState().clearHistory();
    const { insertFurnaceOrderRow, deleteFurnaceOrderRow, setFurnaceOrderEntry } = useFormatStore.getState();
    const { undoEdit, redoEdit } = useTrackerStore.getState();
    const now = () => {
      const sub = useFormatStore.getState().furnaceNative!.subsongs[0];
      expect(sub.ordersLen).toBe(sub.orders[0].length);
      expect(useTrackerStore.getState().patternOrder).toHaveLength(sub.ordersLen);
      return sub.orders;
    };
    insertFurnaceOrderRow(0);
    deleteFurnaceOrderRow(2);
    setFurnaceOrderEntry(1, 0, 7);
    undoEdit();
    expect(now()).toEqual([[0, 0, 1], [7, 2, 3]]);
    undoEdit();
    expect(now()).toEqual([[0, 1], [7, 3]]);
    redoEdit();
    expect(now()).toEqual([[0, 0, 1], [7, 2, 3]]);
    redoEdit();
    expect(now()).toEqual([[0, 0], [7, 2]]);
  });

  it('keeps one row and ignores out-of-range positions', () => {
    load([[5]]);
    useFormatStore.getState().deleteFurnaceOrderRow(0);
    useFormatStore.getState().insertFurnaceOrderRow(4);
    const sub = useFormatStore.getState().furnaceNative!.subsongs[0];
    expect(sub.orders).toEqual([[5]]);
    expect(useTrackerStore.getState().patternOrder.length).toBe(1);
  });
});
