/**
 * useCheeseCutterEngine.ts
 *
 * Live sync from the CheeseCutter Zustand store into the running engine.
 * SID Hardware Output is followed by CheeseCutterEngine itself (followSIDHardware).
 */

import { useEffect } from 'react';
import { useCheeseCutterStore, type CheeseCutterState } from '@/stores/useCheeseCutterStore';
import { encodeCCSequenceRow, CC_SEQ_END_MARKER, CC_MAX_SEQ_ROWS } from '@/lib/import/formats/CheeseCutterParser';

type CCSequences = CheeseCutterState['sequences'];

/**
 * The C64 RAM writes that carry a sequence edit into the running player: each changed
 * row's 4 raw bytes, plus the end marker when the row count changed. A sequence whose
 * new length would run into the next sequence's bytes is skipped (no room in place) and listed in `skipped`.
 * Rows are compared by value, so `prev` may be a fresh decode of the file (the native export does that).
 */
export function ccSequenceWrites(prev: CCSequences, next: CCSequences, seqAddrs: number[]): { addrs: number[]; values: number[]; skipped: number[] } {
  const addrs: number[] = [];
  const values: number[] = [];
  const skipped: number[] = [];
  if (prev === next) return { addrs, values, skipped };
  const sorted = [...new Set(seqAddrs.filter((a) => a > 0))].sort((a, b) => a - b);
  for (let s = 0; s < next.length; s++) {
    const curr = next[s];
    const old = prev[s];
    const base = seqAddrs[s];
    if (curr === old || !old || !base) continue;
    const limit = sorted.find((a) => a > base) ?? 0x10000;
    const lenChanged = curr.rows.length !== old.rows.length;
    const same = (a: CCSequences[number]['rows'][number], b: CCSequences[number]['rows'][number] | undefined) =>
      a === b || (!!b && a.instrument === b.instrument && a.tied === b.tied && a.note === b.note && a.command === b.command);
    if (!lenChanged && curr.rows.every((row, r) => same(row, old.rows[r]))) continue;
    if (curr.rows.length > CC_MAX_SEQ_ROWS || base + curr.rows.length * 4 + 1 > limit) { skipped.push(s); continue; }
    for (let r = 0; r < curr.rows.length; r++) {
      if (!lenChanged && same(curr.rows[r], old.rows[r])) continue;
      encodeCCSequenceRow(curr.rows[r]).forEach((b, k) => { addrs.push(base + r * 4 + k); values.push(b); });
    }
    if (lenChanged) { addrs.push(base + curr.rows.length * 4); values.push(CC_SEQ_END_MARKER); }
  }
  return { addrs, values, skipped };
}

/**
 * Hook that pushes CheeseCutter voice mutes into the playing CheeseCutterEngine.
 * Call this once in the CheeseCutter view component tree.
 */
/** Voice mute flags as the engine's mask: bit v set = voice v muted. */
export function ccMuteMask(channelMutes: boolean[]): number {
  return channelMutes.reduce((mask, muted, v) => (muted ? mask | (1 << v) : mask), 0);
}

export function useCheeseCutterLiveSync(): void {
  // Sequence edits reach the engine through installCCTrackerProjection (song lifetime); this hook carries mutes.
  useEffect(() => useCheeseCutterStore.subscribe((state, prevState) => {
    if (state.channelMutes === prevState.channelMutes) return;
    void import('@/engine/cheesecut/CheeseCutterEngine').then(({ CheeseCutterEngine }) => {
      if (CheeseCutterEngine.hasInstance()) CheeseCutterEngine.getInstance().setMuteMask(ccMuteMask(state.channelMutes));
    });
  }), []);
}
