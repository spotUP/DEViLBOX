/**
 * A drawn editor that cannot keep what is turned in it yet: it has not been given the voice of its instrument, so
 * it cannot tell an edit from the difference between two voices (DX7 before its engine answers; without a firmware
 * ROM the engine never does). The picture says so here; the notices outside it read it (RomMissingNotice,
 * PictureKeepsNothingNotice). Keyed by instrument, no synth is named.
 */
import { useSyncExternalStore } from 'react';

const waiting = new Map<number, number>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** The picture of this instrument keeps nothing from now on; the returned function ends that. */
export function pictureKeepsNothing(instrumentId: number): () => void {
  waiting.set(instrumentId, (waiting.get(instrumentId) ?? 0) + 1);
  tell();
  return () => {
    const left = (waiting.get(instrumentId) ?? 1) - 1;
    if (left > 0) waiting.set(instrumentId, left); else waiting.delete(instrumentId);
    tell();
  };
}

export const usePictureKeepsNothing = (instrumentId: number | undefined): boolean =>
  useSyncExternalStore(subscribe, () => instrumentId !== undefined && waiting.has(instrumentId), () => false);
