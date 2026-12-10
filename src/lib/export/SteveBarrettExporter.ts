/**
 * SteveBarrettExporter.ts - save a Steve Barrett (sb.*) song: the module it was loaded from, with each edited grid note
 * written into the note byte that played it and each edited effect into its event's command or envelope byte. The grid
 * is a row-step reading of song 1 (SteveBarrettParser.ts); its `noteBytes` pair each note cell with the file byte of its
 * event and the grid note it showed ((byte + transpose) & $FF + 1), so the transpose in force is recovered from the
 * loaded byte; its `commandBytes` name the command byte and envelope prefix of the same event. Same length, byte-exact
 * where nothing was edited. A note where no event plays, a removed note, a note whose byte would leave 0..$79, an added
 * or removed command or envelope (the event would change length), a command changed to one of another length, a chord
 * arpeggio the chord table cannot play and two different edits of one shared byte (a pattern played several times) are
 * warnings, not written.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { editedCells } from '@/lib/song/gridBaseline';
import { noteValueToPitch } from '@/lib/tracker/noteValue';
import { SBR_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { identifySteveBarrett, steveBarrettChordMask, steveBarrettCommandHasParam } from '@/lib/import/formats/SteveBarrettParser';

export interface SteveBarrettExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

/** Note bytes are 0..$79; $7A..$7F are commands and $80 and above are prefixes or pattern ends. */
const MAX_NOTE_BYTE = 0x79;

export async function exportSteveBarrett(song: TrackerSong): Promise<SteveBarrettExportResult> {
  const src = song.uadeEditableFileData;
  if (!src) throw new Error('Steve Barrett export needs the module the song was loaded from');
  const layout = song.uadeVariableLayout;
  if (!layout || layout.formatId !== 'steveBarrett') throw new Error('Steve Barrett export needs the layout the song was loaded with');
  const name = (song.uadeEditableFileName ?? 'module.sb').split('/').pop() ?? 'module.sb';
  const loaded = new Uint8Array(src);
  const out = new Uint8Array(loaded);
  const build = identifySteveBarrett(loaded);
  const key = (p: number, c: number, r: number): string => `${p}:${c}:${r}`;
  const at = new Map((layout.noteBytes ?? []).map((n) => [key(n.pattern, n.channel, n.row), n]));
  const fxAt = new Map((layout.commandBytes ?? []).map((n) => [key(n.pattern, n.channel, n.row), n]));
  const written = new Map<number, number>();
  const warnings: string[] = [];
  /** Write one byte unless an earlier edit of the same shared byte wrote another value. */
  const put = (where: string, offset: number, value: number): void => {
    if (loaded[offset] === value && !written.has(offset)) return;
    const prior = written.get(offset);
    if (prior !== undefined && prior !== value) {
      warnings.push(`${where}: shares its byte with an earlier edit (a pattern played more than once); not written`);
      return;
    }
    out[offset] = value;
    written.set(offset, value);
  };
  for (const { pattern, row, channel, cell } of editedCells(song.patterns)) {
    const where = `pattern ${pattern} voice ${channel + 1} row ${row}`;
    const n = at.get(key(pattern, channel, row));
    const fx = fxAt.get(key(pattern, channel, row));

    // The effect columns: the command (a private 0x5ca..0x5cf or a 0xy chord) and the envelope; Fxx is the speed.
    let cmd: { effTyp: number; eff: number } | undefined;
    let env: number | undefined;
    for (const [effTyp, eff] of [[cell.effTyp, cell.eff], [cell.effTyp2, cell.eff2]]) {
      if (effTyp === SBR_FX.envelope) env = eff;
      else if ((effTyp === 0 && eff !== 0) || (effTyp > SBR_FX.envelope && effTyp <= SBR_FX.slideF)) cmd = { effTyp, eff };
    }
    const cmdAt = fx?.cmd ?? -1;
    const envAt = fx?.env ?? -1;
    if (cmdAt < 0 && cmd) warnings.push(`${where}: adding a command would change the event length; not written`);
    if (cmdAt >= 0 && !cmd) warnings.push(`${where}: removing a command would change the event length; not written`);
    if (cmdAt >= 0 && cmd && build) {
      const was = loaded[cmdAt];
      let to: number;
      let param: number;
      if (cmd.effTyp === 0) {
        to = 0x7d;
        param = steveBarrettChordMask(loaded, build, cmd.eff);
      } else {
        to = 0x70 | (cmd.effTyp & 0xf);
        param = cmd.eff;
      }
      if (param < 0) warnings.push(`${where}: no chord in this build's chord table plays arpeggio ${cmd.eff.toString(16)}; not written`);
      else if (steveBarrettCommandHasParam(to) !== steveBarrettCommandHasParam(was)) warnings.push(`${where}: command ${to.toString(16)} has another length than ${was.toString(16)}; not written`);
      else if ((to === 0x7c || to === 0x7d) && !build.extended) warnings.push(`${where}: this build has no chords; not written`);
      else {
        put(where, cmdAt, to);
        if (steveBarrettCommandHasParam(to)) put(where, cmdAt + 1, param & 0xff);
      }
    }
    if (envAt < 0 && env !== undefined) warnings.push(`${where}: adding an envelope would change the event length; not written`);
    if (envAt >= 0 && env === undefined) warnings.push(`${where}: removing an envelope would change the event length; not written`);
    if (envAt >= 0 && env !== undefined) {
      if (env > 0x1f) warnings.push(`${where}: envelope ${env} is outside 0..31; not written`);
      else put(where, envAt, 0xc0 | env);
    }

    if (!n) {
      if (cell.note !== 0) warnings.push(`${where}: a note where the player runs none is not written`);
      continue;
    }
    if (cell.note === n.note) continue;
    const to = noteValueToPitch(cell.note);
    const from = noteValueToPitch(n.note);
    const nb = to === null || from === null ? -1 : loaded[n.offset] + to - from;
    if (nb < 0 || nb > MAX_NOTE_BYTE) {
      warnings.push(`${where}: note ${cell.note} needs a note byte outside 0..121 under this transpose; not written`);
      continue;
    }
    put(where, n.offset, nb);
  }
  return { data: out, filename: name, warnings };
}
