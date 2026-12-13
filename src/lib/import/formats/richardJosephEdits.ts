/**
 * Richard Joseph: a note typed on a blank row. The grid is the replayer's tick timeline (RichardJosephParser.ts), so the
 * bytes written must not move any later row of the voice. Two places take a note:
 * - A row inside a held row (row length command $83 above 1): the hold is cut there. `note` held for D counts becomes
 *   `$83 k, note, $83 D-k, new note, $83 D`, so both notes together last D counts and the row length in force stays D.
 * - The first silent row after a voice's pattern list stops: the note byte goes before the last end-of-pattern byte.
 * The pattern chunk is the last chunk of the file, so its size long grows and every pattern pointer that lies behind the
 * insertion moves. A note that has no such place, is outside the period table, does not read back on its row, or moves
 * another note is refused with a warning and nothing is written. The pattern is shared by every step that plays it, so
 * the new note shows wherever it plays; the instrument stays the one in force.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { parseChunks, parseRJPFile, rjpNoteByte, type RJPLayout } from './RichardJosephParser';

const be32 = (d: Uint8Array, o: number): number => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0;
const put32 = (d: Uint8Array, o: number, v: number): void => { d[o] = v >>> 24; d[o + 1] = (v >>> 16) & 0xff; d[o + 2] = (v >>> 8) & 0xff; d[o + 3] = v & 0xff; };

const CMD_ROW_LENGTH = 0x83;

export interface RJPAdd { pattern: number; row: number; channel: number; note: number }

/** `file` with the note inserted, or `file` itself and a warning. */
export async function addRichardJosephNote(file: Uint8Array, name: string, a: RJPAdd, warnings: string[]): Promise<Uint8Array> {
  const refuse = (why: string): Uint8Array => { warnings.push(`Richard Joseph voice ${a.channel + 1}, pattern ${a.pattern}, row ${a.row}: ${why}; the note was not written.`); return file; };
  const song = await parseRJPFile(file.slice().buffer as ArrayBuffer, name);
  const layout = song.uadePatternLayout as RJPLayout;
  const hold = layout.holdSlot(a.pattern, a.row, a.channel);
  const append = layout.appendSlot(a.pattern, a.row, a.channel);
  if (!hold && !append) return refuse('no held row covers this row and it is not the first silent row after the pattern list of the voice stops');
  const byte = rjpNoteByte(a.note);
  if (byte < 0) return refuse(`note ${a.note} is not in the module's period table`);
  const chunks = parseChunks(file);
  if (!chunks) return refuse('the chunk layout is not known');
  if (chunks.patternData.offset + chunks.patternData.size !== file.length) return refuse('the pattern chunk is not the end of the file');
  const at = hold ? hold.endAt : append!.eopAt;
  const bytes = hold
    ? [CMD_ROW_LENGTH, hold.counts, file[at], CMD_ROW_LENGTH, hold.rowLength - hold.counts, byte, CMD_ROW_LENGTH, hold.rowLength & 0xff]
    : [byte, file[at]];
  const grown = bytes.length - 1; // the byte at `at` is kept, inside `bytes`
  const out = new Uint8Array(file.length + grown);
  out.set(file.subarray(0, at));
  out.set(bytes, at);
  out.set(file.subarray(at + 1), at + bytes.length);
  put32(out, chunks.patternData.offset - 4, chunks.patternData.size + grown);
  const rel = at - chunks.patternData.offset;
  for (let o = chunks.patternPtrs.offset; o < chunks.patternPtrs.offset + chunks.patternPtrs.size; o += 4) if (be32(out, o) > rel) put32(out, o, be32(out, o) + grown);
  const back = await parseRJPFile(out.slice().buffer as ArrayBuffer, name);
  const noteAt = (p: number, ch: number, r: number): number | undefined => back.patterns[p]?.channels[ch]?.rows[r]?.note;
  if (noteAt(a.pattern, a.channel, a.row) !== a.note) return refuse('the note does not read back on this row');
  const moved = song.patterns.some((pat, p) => pat.channels.some((c, ch) => c.rows.some((cell, r) => cell.note !== 0 && noteAt(p, ch, r) !== cell.note)));
  if (moved) return refuse('another note of the song would move');
  return out;
}

/** The adds the in-place patch could not place, each written in turn (rows of one pattern in ascending order). */
export async function addRichardJosephNotes(file: Uint8Array, name: string, song: TrackerSong, unplaced: Array<Omit<RJPAdd, 'note'>>, warnings: string[]): Promise<Uint8Array> {
  let data = file;
  for (const u of unplaced) data = await addRichardJosephNote(data, name, { ...u, note: song.patterns[u.pattern].channels[u.channel].rows[u.row].note }, warnings);
  return data;
}
