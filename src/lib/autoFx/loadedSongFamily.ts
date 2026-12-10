/**
 * The sound family of the song in the format store, and whether it is 8-bit
 * music. One place decides both, for Auto FX and the master chain's Amiga head.
 * Synchronous and light: the format store is read through the storeAccess
 * registry, so the master chain rebuild can call it without an await and
 * without pulling the format store's import graph (which reaches ToneEngine).
 */
import { getFormatStoreRefOrNull } from '@stores/storeAccess';
import { detectFormat } from '@/lib/import/formatFilenameMatcher';
import { autoFxFamilyOf, type AutoFxFamily } from './autoFxPlan';

interface FormatSlice {
  sourceFileName?: string | null;
  songFormat?: string | null;
  editorMode?: string | null;
}

export function loadedSongFamily(): AutoFxFamily {
  const format = (getFormatStoreRefOrNull()?.getState() ?? {}) as FormatSlice;
  const file = format.sourceFileName ?? '';
  return autoFxFamilyOf({
    registryFamily: file ? detectFormat(file)?.family : null,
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
