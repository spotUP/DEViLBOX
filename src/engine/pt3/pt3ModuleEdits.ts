/**
 * Grid edits for a PT3 song playing on the aylet engine (the real Z80 player reads the module in Z80 memory).
 *
 * A grid note is the note byte the decoder found on that line (pt3NoteOffsets); the C++ module encodes the new note
 * (pt3_encode_note, the song's own note table) and the byte goes into the running tune's memory (AyletEngine.poke),
 * the .ay file (next load, export) and, for a .pt3 song, the module file (save, export). Every encoded byte ends the
 * line like the note byte it replaces, so the line layout stays. An instrument (= PT3 sample) or ornament edit
 * rewrites the line's existing sample / ornament byte in place (pt3_encode_sample / pt3_encode_ornament, same length). Lines with no note or sample byte, volumes
 * and effects are not edited: adding a byte would shift the module.
 *
 * Two layouts:
 * - .pt3 song: zxtuneFileData is the module; ayFileData is the S.V. Bulba wrapper ending with the module, loaded at
 *   the address the C++ wrapper build reports.
 * - .ay EMUL song with the module in a memory block (pt3ModuleAt): the module is a view into ayFileData and the
 *   tune's own player reads it at pt3ModuleAt.z80Addr.
 */
import type { TrackerSong } from '../TrackerReplayer';
import type { LiveCellEdit } from '../replayer/liveCellEdits';

/**
 * Writes each edit's note / sample / ornament byte into `file` (the PT3 module) in place and returns the bytes
 * written plus the Z80 address the .ay build loads the module at. Bytes that already play the cell's value are left
 * alone, so passing every grid cell of an unedited song writes nothing. The live path and the .pt3 export
 * (Pt3Exporter) share this.
 */
export async function writePt3Edits(song: TrackerSong, file: Uint8Array, edits: readonly LiveCellEdit[]): Promise<{ written: Array<[number, number]>; moduleAddr: number }> {
  const written: Array<[number, number]> = [];
  const offsets = song.pt3NoteOffsets;
  if (!offsets) return { written, moduleAddr: 0 };
  const { pt3EncodeNotes } = await import('./pt3EditWasm');
  const { bytes, moduleAddr, xmOf, sampleByte, ornamentByte } = await pt3EncodeNotes(file.slice(), edits.map((e) => e.cell.note ?? 0));
  const put = (off: number, b: number) => { file[off] = b; written.push([off, b]); };
  edits.forEach(({ pattern, row, channel, cell }, i) => {
    const off = offsets[pattern]?.[row]?.[channel] ?? -1;
    if (off >= 0 && bytes[i] >= 0 && off < file.length && xmOf(file[off]) !== (cell.note ?? 0)) put(off, bytes[i]);
    const sOff = song.pt3SampleOffsets?.[pattern]?.[row]?.[channel] ?? -1;
    const b = sOff >= 0 && sOff < file.length && cell.instrument ? sampleByte(file[sOff], cell.instrument) : -1;
    if (b >= 0 && b !== file[sOff]) put(sOff, b);
    const oOff = song.pt3OrnamentOffsets?.[pattern]?.[row]?.[channel] ?? -1;
    const ob = oOff >= 0 && oOff < file.length && (cell.ornament ?? -1) >= 0 ? ornamentByte(file[oOff], cell.ornament!) : -1;
    if (ob >= 0 && ob !== file[oOff]) put(oOff, ob);
  });
  return { written, moduleAddr };
}

export async function applyPt3ModuleEdits(song: TrackerSong, edits: readonly LiveCellEdit[]): Promise<void> {
  if (!song.pt3NoteOffsets || !song.ayFileData) return;
  const ay = new Uint8Array(song.ayFileData);
  const embedded = song.pt3ModuleAt;
  if (!embedded && !song.zxtuneFileData) return;
  const file = embedded
    ? ay.subarray(embedded.offset, embedded.offset + embedded.length)
    : new Uint8Array(song.zxtuneFileData!);
  const { written, moduleAddr } = await writePt3Edits(song, file, edits);
  if (written.length === 0) return;
  // .pt3: the wrapper ends with the module; mirror the bytes there. Embedded: `file` already is the module inside the .ay file.
  if (!embedded) for (const [off, b] of written) ay[ay.length - file.length + off] = b;
  const z80At = embedded ? embedded.z80Addr : moduleAddr;
  const { AyletEngine } = await import('../aylet/AyletEngine');
  if (AyletEngine.hasInstance()) AyletEngine.getInstance().poke(written.map(([off, b]) => [z80At + off, b]));
}
