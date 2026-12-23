/**
 * Chip songs whose engine runs the whole file but whose grid is the song's own stored patterns, proven against the
 * replayer. They open in the pattern editor, not in the scope view. Decided from the file bytes, so a restored
 * project answers the same as a fresh import.
 *
 *  - 'pt3': PT3, as .pt3 (ZxtuneParser sets the module and its .ay wrapper) or inside an .ay (AYParser).
 *  - 'strc': ZXAY STRC (compiled Sound Tracker); edits are encoded into the file by strcGrid.ts.
 */
export interface ChipGridFields { ayFileData?: unknown; zxtuneFileData?: unknown; pt3NoteOffsets?: unknown }

export function storedChipGrid(song: ChipGridFields): 'pt3' | 'strc' | null {
  const ay = song.ayFileData;
  if (!(ay instanceof ArrayBuffer) || ay.byteLength < 8) return null;
  if (song.pt3NoteOffsets || song.zxtuneFileData) return 'pt3';
  return String.fromCharCode(...new Uint8Array(ay, 0, 8)) === 'ZXAYSTRC' ? 'strc' : null;
}
