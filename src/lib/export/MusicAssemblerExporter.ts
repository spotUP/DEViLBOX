/**
 * MusicAssemblerExporter.ts - Export Music Assembler (.ma) files
 *
 * The module's own bytes with the grid's edits patched in: the grid is the replayer's walk (maGrid.ts), so a
 * changed note or instrument is a byte patch of the track event it was drawn from (maGridEdits.ts), and an
 * unedited song exports byte-identical. (The WASM engine's ma_save returns the original binary, so asking it
 * could never carry an edit.)
 */

import type { TrackerSong } from '@/engine/TrackerReplayer';
import { applyMaGridEdits } from '@/lib/import/formats/maGridEdits';
import { loadMaModule, MA_PERIODS } from '@/lib/import/formats/maModule';

export interface MusicAssemblerExportResult {
  data: Blob;
  filename: string;
  warnings: string[];
}

export async function exportAsMusicAssembler(song: TrackerSong): Promise<MusicAssemblerExportResult> {
  const fileData = song.maFileData;
  if (!fileData || fileData.byteLength === 0) {
    throw new Error('No Music Assembler file data available for export');
  }

  const baseName = (song.name || 'untitled').replace(/[^a-zA-Z0-9_-]/g, '_');
  const r = applyMaGridEdits(new Uint8Array(fileData), song.patterns, song.fileSubsongs?.current ?? 0);
  return {
    data: new Blob([r.data as unknown as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' }),
    filename: `${baseName}.ma`,
    warnings: r.warnings,
  };
}

/**
 * The song with one note in it, for a key: the first voice plays `instrument` (0-based) at `xmNote` and holds it, the
 * other voices rest. Null when the player has no such note (its table is C-0 to B-3) or the song no such instrument.
 *
 * Offsets in the file are 16 bits, so the note goes where the song's position lists and tracks were. The player counts
 * its samples up to the lowest position list, so that is the one to reuse. The track is written at the start of the
 * track data: a track of the song's own can be two bytes at the end of the file (thanatos.ma).
 */
export function maKeyModule(file: ArrayBuffer, instrument: number, xmNote: number): ArrayBuffer | null {
  const m = loadMaModule(new Uint8Array(file));
  // an instrument event has 6 bits for the number
  if (!m || !m.instruments[instrument] || instrument > 63 || xmNote < 1 || xmNote > MA_PERIODS.length) return null;
  if (m.tracksStartOffset + 4 > file.byteLength) return null;
  const copy = new Uint8Array(file.slice(0));
  const list = Math.min(...m.positionLists.keys());
  const rest = list + 4;
  // track 0 once, then the end that holds the voice; `rest` holds without a track
  copy.set([0x00, 0x00, 0xfe, 0x00, 0xfe, 0x00], m.moduleStartOffset + list);
  const { subSongCount, subSongPositionListOffset } = m.offsets;
  for (let i = 0; i < subSongCount; i++) {
    copy.set([list, rest, rest, rest].flatMap((o) => [o >> 8, o & 0xff]), subSongPositionListOffset + i * 8);
  }
  copy.set([0x00, 0x00], m.moduleStartOffset); // the offset of track 0
  copy.set([0xc0 | instrument, xmNote - 1, 0x00, 0xff], m.tracksStartOffset);
  return copy.buffer;
}
