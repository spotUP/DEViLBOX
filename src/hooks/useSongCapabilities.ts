import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useFormatStore } from '@stores/useFormatStore';
import { songCapabilities, limitCellEntry, type SongCapabilities, type CellEntryField } from '@/lib/formats/songCapabilities';
import { FORMAT_LIMITS } from '@lib/formatCompatibility';
import { editorModeOfSong, type EditorModeSongFields } from '@/lib/formats/editorModeOfSong';
import { notify } from '@stores/useNotificationStore';

/**
 * Capabilities of the loaded song (plan 2026-12-06 format-relevant UI).
 * Components gate panels on `caps.has(...)` and show `caps.reason(...)`;
 * they never inspect the format themselves.
 */
export function useSongCapabilities(): SongCapabilities {
  const input = useFormatStore(useShallow((s) => ({
    activeFormatId: s.activeFormatId,
    editorMode: s.editorMode,
    songFormat: s.songFormat,
    sourceFormat: s.songSourceFormat,
    hasRawSid: s.c64SidFileData !== null,
    chipIds: s.furnaceNative?.chipIds ?? null,
    projectDocument: s.projectDocument,
  })));
  // useMemo: caps carries closures; a stable object keeps memoised consumers from re-rendering.
  return useMemo(() => songCapabilities(input, FORMAT_LIMITS), [input]);
}

/** Capabilities of the loaded song outside React (stores, input handlers, MCP): same input as the hook. */
export function activeSongCapabilities(): SongCapabilities {
  const f = useFormatStore.getState();
  return songCapabilities({
    activeFormatId: f.activeFormatId, editorMode: f.editorMode, songFormat: f.songFormat, sourceFormat: f.songSourceFormat,
    hasRawSid: f.c64SidFileData != null, chipIds: f.furnaceNative?.chipIds, projectDocument: f.projectDocument,
  }, FORMAT_LIMITS);
}

/**
 * Note-off keys (CapsLock / ` / kill keys) in a song whose format has no note-off (MOD, HVL/AHX): warn with the reason and
 * return true, before any editor's write path, so every view refuses the same way whoever owns cell entry.
 */
export function refuseNoteOff(): boolean {
  const reason = activeSongCapabilities().reason('note-off');
  if (reason) notify.warning(reason);
  return reason !== null;
}

/** Capabilities of a song that is not the loaded one (a DJ deck's song): from its own format. */
export function songCapabilitiesOf(
  song: EditorModeSongFields & { format?: string | null; furnaceNative?: { chipIds?: readonly number[] } | null; c64SidFileData?: unknown },
): SongCapabilities {
  return songCapabilities({
    songFormat: song.format, editorMode: editorModeOfSong(song),
    hasRawSid: song.c64SidFileData != null, chipIds: song.furnaceNative?.chipIds,
  }, FORMAT_LIMITS);
}

/** Format limit gate for typed cell values, keyboard and mobile (songCapabilities.limitCellEntry):
 *  the value to store, clamped to the format's range, or null (with a warning) when the format cannot store it. */
export function limitedEntry(field: CellEntryField, value: number, effTyp?: number): number | null {
  const r = limitCellEntry(activeSongCapabilities().limits, field, value, effTyp);
  if (r.ok) return r.value;
  notify.warning(r.reason);
  return null;
}
