/**
 * The song scheduler's way to the clip launcher. The launcher's store registers its row step here when it loads,
 * so the replayer never imports a store: that import put the launcher in the store import cycle
 * (songPersistenceImportCycle.test.ts). Until the store loads, nothing can be launched and the song plays as written.
 */
import type { TrackerCell } from '@typedefs/tracker';
import type { LauncherPatterns } from './clipLauncher';

export interface LauncherRow {
  /** Per channel: undefined = the song's own cell, null = silent, else the clip's cell. */
  cells: (TrackerCell | null | undefined)[];
  songSilent: boolean;
}

export type LauncherStep = (songRow?: number, patterns?: LauncherPatterns) => LauncherRow | null;

let step: LauncherStep | null = null;

export function registerLauncherStep(fn: LauncherStep): void { step = fn; }

/** One row of the launcher clock; null when the launcher plays nothing. */
export const stepLauncherRow: LauncherStep = (songRow, patterns) => step?.(songRow, patterns) ?? null;
