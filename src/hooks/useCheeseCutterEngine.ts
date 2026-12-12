/**
 * useCheeseCutterEngine.ts
 *
 * React hook that bridges the CheeseCutter Zustand store with the C64SIDEngine.
 * Acquires the engine from TrackerReplayer when a .ct file is loaded
 * and provides the SID engine reference for hardware SID output.
 *
 * Playback position is pushed to the store by the engine itself (same as SF2).
 *
 * Follows the same pattern as useSF2Engine.ts.
 *
 * Usage:
 *   const { engine } = useCheeseCutterEngine();
 */

import { useEffect, useState } from 'react';
import { useCheeseCutterStore, type CheeseCutterState } from '@/stores/useCheeseCutterStore';
import { encodeCCSequenceRow, CC_SEQ_END_MARKER, CC_MAX_SEQ_ROWS } from '@/lib/import/formats/CheeseCutterParser';
import type { C64SIDEngine } from '@/engine/C64SIDEngine';

// Lazy import to avoid circular deps
let _getTrackerReplayer: (() => any) | null = null;
async function getTrackerReplayer(): Promise<any> {
  if (!_getTrackerReplayer) {
    const mod = await import('@/engine/TrackerReplayer');
    _getTrackerReplayer = mod.getTrackerReplayer;
  }
  return _getTrackerReplayer();
}

export interface CheeseCutterEngineState {
  engine: C64SIDEngine | null;
  isPlaying: boolean;
}

/**
 * Hook to access the C64SIDEngine from the TrackerReplayer when CC is loaded.
 */
export function useCheeseCutterEngine(): CheeseCutterEngineState {
  const [engine, setEngine] = useState<C64SIDEngine | null>(null);
  const loaded = useCheeseCutterStore((s) => s.loaded);
  const playing = useCheeseCutterStore((s) => s.playing);

  // Acquire engine reference when CC is loaded
  useEffect(() => {
    if (!loaded) {
      setEngine(null);
      return;
    }

    let cancelled = false;

    const acquire = async () => {
      try {
        const replayer = await getTrackerReplayer();
        // CheeseCutter uses the C64SIDEngine — same as GoatTracker
        const c64 = replayer?.getC64SIDEngine?.() ?? null;
        if (!cancelled) setEngine(c64);
      } catch {
        if (!cancelled) setEngine(null);
      }
    };

    acquire();
    const interval = setInterval(acquire, 1000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [loaded]);

  return {
    engine,
    isPlaying: playing,
  };
}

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
 * Hook that pushes CheeseCutter sequence edits into the playing CheeseCutterEngine's RAM.
 * Call this once in the CheeseCutter view component tree.
 */
/** Voice mute flags as the engine's mask: bit v set = voice v muted. */
export function ccMuteMask(channelMutes: boolean[]): number {
  return channelMutes.reduce((mask, muted, v) => (muted ? mask | (1 << v) : mask), 0);
}

export function useCheeseCutterLiveSync(): void {
  useEffect(() => useCheeseCutterStore.subscribe((state, prevState) => {
    const { addrs, values } = ccSequenceWrites(prevState.sequences, state.sequences, state.sequenceAddrs);
    const muteChanged = state.channelMutes !== prevState.channelMutes;
    if (addrs.length === 0 && !muteChanged) return;
    void import('@/engine/cheesecut/CheeseCutterEngine').then(({ CheeseCutterEngine }) => {
      if (!CheeseCutterEngine.hasInstance()) return;
      const engine = CheeseCutterEngine.getInstance();
      if (addrs.length > 0) engine.writeBytes(addrs, values);
      if (muteChanged) engine.setMuteMask(ccMuteMask(state.channelMutes));
    });
  }), []);
}
