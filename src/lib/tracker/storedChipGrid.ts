/**
 * Chip songs whose engine runs the whole file but whose grid is the song's own stored patterns, proven against the
 * replayer. They open in the pattern editor, not in the scope view. Decided from the file bytes, so a restored
 * project answers the same as a fresh import.
 *
 *  - 'editable': PT3, as .pt3 (ZxtuneParser sets the module and its .ay wrapper) or inside an .ay (AYParser).
 *  - 'read-only': ZXAY STRC: the replayer reads the patterns, but nothing writes them back.
 */
export interface ChipGridFields { ayFileData?: unknown; zxtuneFileData?: unknown; pt3NoteOffsets?: unknown }

export function storedChipGrid(song: ChipGridFields): 'editable' | 'read-only' | null {
  const ay = song.ayFileData;
  if (!(ay instanceof ArrayBuffer) || ay.byteLength < 8) return null;
  if (song.pt3NoteOffsets || song.zxtuneFileData) return 'editable';
  return String.fromCharCode(...new Uint8Array(ay, 0, 8)) === 'ZXAYSTRC' ? 'read-only' : null;
}
