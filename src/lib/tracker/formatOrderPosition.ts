/**
 * The FT2 panel's Position is the one order-position control (owner 2026-12-16: no duplicate controls). CheeseCutter
 * and SID Factory II keep their stopped edit position in their own store (orderCursor: the grid, keyboard and play
 * markers read it), so the FT2 Position reads and writes that store for those formats.
 */
import { useCheeseCutterStore } from '@stores/useCheeseCutterStore';
import { useSF2Store } from '@stores/useSF2Store';
import type { FormatStore } from '@stores/useFormatStore';

type EditorMode = FormatStore['editorMode'];

/** The format store's order position, or null when the format has none (the tracker position is the position). */
export function useFormatOrderCursor(editorMode: EditorMode): number | null {
  const cc = useCheeseCutterStore((s) => s.orderCursor);
  const sf2 = useSF2Store((s) => s.orderCursor);
  if (editorMode === 'cheesecutter') return cc;
  if (editorMode === 'sidfactory2') return sf2;
  return null;
}

/** Writes the order position to the format store that owns it; the caller also moves the tracker position. */
export function setFormatOrderCursor(editorMode: EditorMode, pos: number): void {
  if (editorMode === 'cheesecutter') useCheeseCutterStore.getState().setOrderCursor(pos);
  else if (editorMode === 'sidfactory2') useSF2Store.getState().setOrderCursor(pos);
}
