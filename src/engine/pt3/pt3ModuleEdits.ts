/**
 * Grid edits for a PT3 song playing on the aylet engine (the real Z80 player reads the module in Z80 memory).
 *
 * A grid note is the note byte the decoder found on that line (pt3NoteOffsets); the C++ module encodes the new note
 * (pt3_encode_note, the song's own note table) and the byte goes into the running tune's memory (AyletEngine.poke),
 * the .ay file (next load, export) and, for a .pt3 song, the module file (save, export). Every encoded byte ends the
 * line like the note byte it replaces, so the line layout stays. Lines with no note byte, instruments, volumes and
 * effects are not edited.
 *
 * Two layouts:
 * - .pt3 song: zxtuneFileData is the module; ayFileData is the S.V. Bulba wrapper ending with the module, loaded at
 *   the address the C++ wrapper build reports.
 * - .ay EMUL song with the module in a memory block (pt3ModuleAt): the module is a view into ayFileData and the
 *   tune's own player reads it at pt3ModuleAt.z80Addr.
 */
import type { TrackerSong } from '../TrackerReplayer';
import type { LiveCellEdit } from '../replayer/liveCellEdits';

export async function applyPt3ModuleEdits(song: TrackerSong, edits: readonly LiveCellEdit[]): Promise<void> {
  const offsets = song.pt3NoteOffsets;
  if (!offsets || !song.ayFileData) return;
  const ay = new Uint8Array(song.ayFileData);
  const embedded = song.pt3ModuleAt;
  if (!embedded && !song.zxtuneFileData) return;
  const file = embedded
    ? ay.subarray(embedded.offset, embedded.offset + embedded.length)
    : new Uint8Array(song.zxtuneFileData!);
  const { pt3EncodeNotes } = await import('./pt3EditWasm');
  const { bytes, moduleAddr, xmOf } = await pt3EncodeNotes(file.slice(), edits.map((e) => e.cell.note ?? 0));
  // .pt3: the wrapper ends with the untouched module. Embedded: `file` already is the module inside the .ay file.
  const modAt = embedded ? -1 : ay.length - file.length;
  const z80At = embedded ? embedded.z80Addr : moduleAddr;
  const pokes: Array<[number, number]> = [];
  edits.forEach(({ pattern, row, channel }, i) => {
    const off = offsets[pattern]?.[row]?.[channel] ?? -1;
    if (off < 0 || bytes[i] < 0 || off >= file.length || xmOf(file[off]) === (edits[i].cell.note ?? 0)) return;
    file[off] = bytes[i];
    if (modAt >= 0) ay[modAt + off] = bytes[i];
    pokes.push([z80At + off, bytes[i]]);
  });
  if (pokes.length === 0) return;
  const { AyletEngine } = await import('../aylet/AyletEngine');
  if (AyletEngine.hasInstance()) AyletEngine.getInstance().poke(pokes);
}
