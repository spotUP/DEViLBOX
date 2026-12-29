/**
 * The silent boot restore, as a gate song loads wait on.
 *
 * Boot restores the last session without asking. A song load requested while
 * that restore is still running (an MCP load_file, a dropped file, a deep link)
 * must land AFTER it, or the restore would overwrite the song that was just
 * loaded. openSong awaits whenBootRestoreDone() next to whenStartupJingleDone().
 */

import { expectRevealPart, reportRevealPart, RESTORE_PART } from './revealGate';

let pending = false;
let waiters: Array<() => void> = [];
/** A press on Play during the restore: the start it asks for, run once the restored song is there. */
let heldPlay: (() => void) | null = null;

/**
 * Hold a press on Play while the restore runs: the placeholder song must not start, and the restore's
 * unload stops the transport, which lost the press. False = no restore is running, start now.
 * `toggles`: a second press takes the first one back (Play Song, Space); otherwise it replaces it.
 */
export function holdPlay(start: () => void, toggles: boolean): boolean {
  if (!pending) return false;
  heldPlay = toggles && heldPlay ? null : start;
  return true;
}

/** Stop pressed during the restore. */
export function dropHeldPlay(): void {
  heldPlay = null;
}

/** Mark the restore as running. Call synchronously at boot, before any IO. */
export function beginBootRestore(): void {
  pending = true;
  // The restored song is part of the first view: the app shows with it, not before it.
  expectRevealPart(RESTORE_PART);
}

/** The restore has applied, found nothing, or failed. Releases every waiting load. */
export function endBootRestore(): void {
  pending = false;
  reportRevealPart(RESTORE_PART);
  const release = waiters;
  waiters = [];
  for (const fn of release) fn();
  const start = heldPlay;
  heldPlay = null;
  start?.();
}

/** Resolves at once when no restore is running, otherwise when it ends. */
export function whenBootRestoreDone(): Promise<void> {
  if (!pending) return Promise.resolve();
  return new Promise<void>((resolve) => { waiters.push(resolve); });
}

/** Test hook. */
export function resetBootRestoreForTest(): void {
  heldPlay = null;
  endBootRestore();
}
