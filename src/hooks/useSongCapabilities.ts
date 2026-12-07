import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useFormatStore } from '@stores/useFormatStore';
import { songCapabilities, type SongCapabilities } from '@/lib/formats/songCapabilities';
import { FORMAT_LIMITS } from '@lib/formatCompatibility';
import { editorModeOfSong, type EditorModeSongFields } from '@/lib/formats/editorModeOfSong';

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
    hasRawSid: s.c64SidFileData !== null,
    chipIds: s.furnaceNative?.chipIds ?? null,
  })));
  // useMemo: caps carries closures; a stable object keeps memoised consumers from re-rendering.
  return useMemo(() => songCapabilities(input, FORMAT_LIMITS), [input]);
}

/** Capabilities of the loaded song outside React (stores, input handlers, MCP): same input as the hook. */
export function activeSongCapabilities(): SongCapabilities {
  const f = useFormatStore.getState();
  return songCapabilities({
    activeFormatId: f.activeFormatId, editorMode: f.editorMode, songFormat: f.songFormat,
    hasRawSid: f.c64SidFileData != null, chipIds: f.furnaceNative?.chipIds,
  }, FORMAT_LIMITS);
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
