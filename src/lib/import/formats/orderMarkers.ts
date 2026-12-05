/**
 * IT / S3M order list markers: 254 ("+++") is a separator the player skips, 255 ("---") ends the song.
 * Bxx counts order slots in the file, separators included, so dropping the separators from the song
 * positions must also move every Bxx target onto the compacted list.
 */
import type { Pattern } from '@/types';

/** Position jump in the XM numbering every tracker importer maps to. */
const POSITION_JUMP = 0x0B;

export interface OrderList {
  /** Pattern numbers in play order, separators dropped, cut at the first end marker. */
  orders: number[];
  /** File order slot -> index in `orders`; a separator slot points at the next kept order. */
  slotToPosition: number[];
}

export function readOrderList(slot: (i: number) => number, count: number): OrderList {
  const orders: number[] = [];
  const slotToPosition: number[] = [];
  let ended = false;
  for (let i = 0; i < count; i++) {
    slotToPosition.push(orders.length);
    const val = slot(i);
    if (val === 255) ended = true;
    if (!ended && val !== 254) orders.push(val);
  }
  return { orders, slotToPosition };
}

/** Rewrite Bxx params from file order slots to `orders` indices; a no-op when no separator was dropped. */
export function remapPositionJumps(patterns: Pattern[], { slotToPosition }: OrderList): void {
  if (slotToPosition.every((pos, slot) => pos === slot)) return;
  const end = slotToPosition.length > 0 ? slotToPosition[slotToPosition.length - 1] + 1 : 0;
  const target = (slot: number) => (slot < slotToPosition.length ? slotToPosition[slot] : end);
  for (const pattern of patterns) {
    for (const channel of pattern.channels) {
      for (const cell of channel.rows) {
        if (cell.effTyp === POSITION_JUMP) cell.eff = target(cell.eff);
        if (cell.effTyp2 === POSITION_JUMP) cell.eff2 = target(cell.eff2);
      }
    }
  }
}
