/**
 * The sound family of the song in the format store, and whether it is 8-bit
 * music. One place decides both, for Auto FX and the master chain's Amiga head.
 * Synchronous and light: the format store is read through the storeAccess
 * registry, so the master chain rebuild can call it without an await and
 * without pulling the format store's import graph (which reaches ToneEngine).
 */
import { getFormatStoreRefOrNull } from '@stores/storeAccess';
import { detectFormat } from '@/lib/import/formatFilenameMatcher';
import { isUADEFormat } from '@/lib/import/uadeExtensions';
import { autoFxFamilyOf, type AutoFxFamily } from './autoFxPlan';

interface FormatSlice {
  sourceFileName?: string | null;
  songFormat?: string | null;
  editorMode?: string | null;
}

/** Amiga trackers the registry files under 'pc-tracker', the family that marks them editable and exportable. */
const AMIGA_TRACKER_KEYS = new Set(['unic', 'stk', 'stp', 'nst', 'nru']);

function registryFamilyOf(file: string): string | null {
  const def = file ? detectFormat(file) : null;
  // UADE plays many Amiga formats the registry has no entry for.
  if (!def) return file && isUADEFormat(file) ? 'uade-only' : null;
  if (AMIGA_TRACKER_KEYS.has(def.key)) return 'amiga-native';
  // MO3 is a container: the song format inside decides, as for libopenmpt's own formats.
  return def.key === 'mo3' ? 'libopenmpt' : def.family;
}

export function loadedSongFamily(): AutoFxFamily {
  const format = (getFormatStoreRefOrNull()?.getState() ?? {}) as FormatSlice;
  const file = format.sourceFileName ?? '';
  return autoFxFamilyOf({
    registryFamily: registryFamilyOf(file),
    songFormat: format.songFormat,
    editorMode: format.editorMode,
  });
}

/**
 * 8-bit music (owner 2026-12-10): Amiga (MOD family, UADE, TFMX ...) and the
 * chip formats (C64 SID, NES, Game Boy, PSG chips).
 */
export function isEightBitFamily(family: AutoFxFamily): boolean {
  return family === 'amiga' || family === 'chip';
}

export const isEightBitSongLoaded = (): boolean => isEightBitFamily(loadedSongFamily());
