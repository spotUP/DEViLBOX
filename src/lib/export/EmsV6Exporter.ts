/**
 * EmsV6Exporter.ts - save an EMS v6 (.ems, tag "E.M.S. V6") song: the module it was loaded from, with each edited grid note
 * written into the note command that played it. The grid is a reading of the player (EMSv6Parser.ts), so a cell is not a place
 * in the file: the parser's `noteBytes` pairs each note cell with the file byte of its command (a note byte, or a glide's
 * first argument), and an edited note is that byte moved by the cell's change. Same length, and byte-exact where nothing was
 * edited. A note typed on a later row of a command (a note, glide or tie lasts `track speed` rows; the parser's `holds`) splits
 * it, as SidMon II does (SidMon2Exporter growPatternStream): speed commands cut the command to the rows before the note, the
 * note gets the rest and the speed is set back; the stream grows, so the pattern offsets behind it and the section size move.
 * A note on a row no splittable command covers, a removed note, a note outside the grid range and two edits of one shared
 * byte (a pattern played several times) come back as warnings and are not written.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { editedCells } from '@/lib/song/gridBaseline';
import { EMSV6_GRID_NOTE_OFFSET, EMSV6_NOTE_RANGE, emsV6CommandLength, emsV6PatternSection } from '@/lib/import/formats/EMSv6Parser';

export interface EmsV6ExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

/** The highest note byte: 0xEF and above are commands. */
const MAX_NOTE_BYTE = 0xee;
/** The highest grid note a note command can play (period table index 96). */
const MAX_GRID_NOTE = 96;

type Hold = NonNullable<NonNullable<TrackerSong['uadeVariableLayout']>['holds']>[number];
/** The notes typed inside one command: `k` rows after its first row, the note byte, and a grid instrument when it is not the one in force. */
interface Split { hold: Hold; adds: Array<{ k: number; note: number; instrument: number }> }

const SPEED = 0xfd, INSTRUMENT = 0xfe;

/**
 * Replaces each split command by [speed k] command [speed d] note ... [speed back]: every piece lasts the rows to the next
 * one, a speed command is written only where the speed changes, and the track speed is what it was when the stream goes on.
 * A tie hit on its first row becomes the note. Then every pattern offset behind a grown command moves, the section size
 * (header u32) follows and the section is padded to a word (the instruments behind it are read as words).
 */
function growPatterns(module: Uint8Array, splits: Map<number, Split>): Uint8Array {
  const { base, sizeAt } = emsV6PatternSection(module);
  const v = new DataView(module.buffer, module.byteOffset, module.byteLength);
  const size = v.getUint32(sizeAt);
  const count = v.getUint32(base) / 4;
  const ptrs = Array.from({ length: count }, (_, i) => v.getUint32(base + 4 * i));
  const bytes = Array.from(module.subarray(0, base + size));
  for (const [at, { hold, adds }] of [...splits].sort((a, b) => b[0] - a[0])) {
    const total = hold.span + 1;
    const command = bytes.slice(at, at + emsV6CommandLength(bytes[at]));
    const ins: number[] = [];
    let speed = total & 0xff;
    const piece = (rows: number, body: number[]): void => {
      if ((rows & 0xff) !== speed) { speed = rows & 0xff; ins.push(SPEED, speed); }
      ins.push(...body);
    };
    adds.sort((a, b) => a.k - b.k);
    if (adds[0].k > 0) piece(adds[0].k, command);
    adds.forEach((a, i) => {
      const body = [a.note];
      // The instrument command takes the typed instrument; the one in force comes back behind the note.
      if (a.instrument > 0 && hold.instrument) { body.unshift(INSTRUMENT, a.instrument - 1); body.push(INSTRUMENT, hold.instrument - 1); }
      piece((adds[i + 1]?.k ?? total) - a.k, body);
    });
    piece(total, []);
    bytes.splice(at, command.length, ...ins);
    const grown = ins.length - command.length;
    for (let i = 0; i < ptrs.length; i++) if (base + ptrs[i] > at) ptrs[i] += grown;
  }
  if ((bytes.length - base) & 1) bytes.push(0xff);
  const out = new Uint8Array(bytes.length + module.length - (base + size));
  out.set(bytes);
  out.set(module.subarray(base + size), bytes.length);
  const o = new DataView(out.buffer);
  o.setUint32(sizeAt, bytes.length - base);
  ptrs.forEach((x, i) => o.setUint32(base + 4 * i, x));
  return out;
}

export async function exportEmsV6(song: TrackerSong): Promise<EmsV6ExportResult> {
  const src = song.uadeEditableFileData;
  if (!src) throw new Error('EMS v6 export needs the module the song was loaded from');
  const layout = song.uadeVariableLayout;
  if (!layout || layout.formatId !== 'emsv6') throw new Error('EMS v6 export needs the layout the song was loaded with');
  const name = (song.uadeEditableFileName ?? 'module.ems').split('/').pop() ?? 'module.ems';
  const loaded = new Uint8Array(src);
  const out = new Uint8Array(loaded);
  const at = new Map((layout.noteBytes ?? []).map((n) => [`${n.pattern}:${n.channel}:${n.row}`, n]));
  const written = new Map<number, number>();
  const warnings: string[] = [];
  const splits = new Map<number, Split>();
  const rpp = typeof layout.rowsPerPattern === 'number' ? layout.rowsPerPattern : 64;
  for (const { pattern, row, channel, cell } of editedCells(song.patterns)) {
    const where = `pattern ${pattern} voice ${channel + 1} row ${row}`;
    const n = at.get(`${pattern}:${channel}:${row}`);
    if (!n) {
      if (cell.note <= 0) continue;
      const abs = pattern * rpp + row;
      const hold = layout.holds?.find((h) => {
        const k = abs - (h.pattern * rpp + h.row);
        return h.channel === channel && k <= h.span && (h.standalone ? k >= 0 : k > 0);
      });
      if (!hold) { warnings.push(`${where}: a note where the player runs no command that can be split is not written`); continue; }
      if (cell.note < EMSV6_NOTE_RANGE[0] || cell.note > EMSV6_NOTE_RANGE[1] || cell.instrument > 64) {
        warnings.push(`${where}: note ${cell.note} or instrument ${cell.instrument} is outside the player's range; not written`);
        continue;
      }
      const k = abs - (hold.pattern * rpp + hold.row);
      const add = { k, note: cell.note - EMSV6_GRID_NOTE_OFFSET, instrument: cell.instrument > 0 && cell.instrument !== hold.instrument ? cell.instrument : 0 };
      const list = splits.get(hold.at) ?? { hold, adds: [] };
      const same = list.adds.find((a) => a.k === k);
      if (same && (same.note !== add.note || same.instrument !== add.instrument)) warnings.push(`${where}: shares its command with an earlier edit (a pattern played more than once); not written`);
      else if (!same) list.adds.push(add);
      splits.set(hold.at, list);
      continue;
    }
    if (cell.note === n.note) continue;
    if (cell.note < 1 || cell.note > MAX_GRID_NOTE) {
      warnings.push(`${where}: a removed note needs a different command (the stream has no note-off byte); not written`);
      continue;
    }
    const nb = loaded[n.offset] + (cell.note - n.note);
    if (nb < 0 || nb > MAX_NOTE_BYTE) {
      warnings.push(`${where}: note ${cell.note} is outside the range the command can hold; not written`);
      continue;
    }
    const prior = written.get(n.offset);
    if (prior !== undefined && prior !== nb) {
      warnings.push(`${where}: shares its note byte with an earlier edit (a pattern played more than once); not written`);
      continue;
    }
    out[n.offset] = nb;
    written.set(n.offset, nb);
  }
  return { data: splits.size ? growPatterns(out, splits) : out, filename: name, warnings };
}
