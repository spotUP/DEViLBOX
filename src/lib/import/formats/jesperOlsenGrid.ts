/**
 * jesperOlsenGrid.ts - the Jesper Olsen (L/G) grid: every row each voice's
 * driver reads, on the row clock the driver keeps.
 *
 * The driver (JoPlayer, JesperOlsenModule.ts) is run to the host's song end;
 * a grid row is a tick on which a row was due (description §6.6: L adds the
 * tempo to an 8-bit counter, a row every time it wraps - $5A gives rows 3,3,
 * 3,2,... ticks apart; G counts two nibbles, $22 = every 3 ticks), and each
 * row a voice reads sits on the row of the tick it was read. A cell is that
 * file row: the stored note (the voice's transpose at that moment is the
 * layout's playTranspose, never in the cell), rest = note cut,
 * release = note off, its set-words as the instrument column and private
 * effects (jesperOlsenEffectGlyphs.ts), and the step's set-words on the
 * step's first row.
 *
 * A cell maps back to its file row, so an edit is a write of that row's
 * bytes in place (note byte, tie bit, the values of the set-words it has):
 * `joEdit`. What the row has no byte for (a removed note, a set-word it does
 * not have) is refused with the reason.
 */

import type { TrackerCell } from '@/types';
import { JoPlayer, joPeriod, type JoRowRead, type JoSetWord } from './JesperOlsenModule';
import { JO_FIELD_FX, JO_FX } from './jesperOlsenEffectGlyphs';
import {
  joEffectEdit, joEffectsOf, joEmptyCell, joIndexOf, joInstrumentRefusal, joNoteRefusal, joSetEffects, joTypedNote,
  JO_NOTE_CUT, JO_NOTE_OFF, type JoEdit, type JoEffect, type JoStoredEffect,
} from './jesperOlsenCells';

export interface JoGrid {
  /** Tick (0 = the first play call) of every grid row. */
  rowTicks: number[];
  /** reads[row][channel], the row a voice read on that grid row (or undefined). */
  reads: Array<Array<JoRowRead | undefined>>;
  /** The tick the host's song end fired on. */
  endTick: number;
  player: JoPlayer;
}

/** Run subsong `subsong` (0-based) to the song end and lay its row reads on the row clock. */
export function buildJoGrid(bytes: Uint8Array, subsong: number, maxTicks = 50 * 60 * 20): JoGrid {
  const p = new JoPlayer(bytes);
  p.start(subsong + 1);
  while (p.ends.length === 0 && p.tickCount < maxTicks) p.tick();
  const endTick = p.ends[0] ?? p.tickCount - 1;
  const rowTicks = p.rowTicks.filter((t) => t <= endTick);
  const rowOf = new Map(rowTicks.map((t, r) => [t, r]));
  const reads: Array<Array<JoRowRead | undefined>> = rowTicks.map(() => [undefined, undefined, undefined, undefined]);
  for (const r of p.reads) {
    const row = rowOf.get(r.tick);
    if (row === undefined) continue;
    reads[row][r.channel] = r;
  }
  return { rowTicks, reads, endTick, player: p };
}

/** The set-words a cell shows, in the order the driver runs them: the step's, then the row's. */
function commandsOf(read: JoRowRead): JoSetWord[] {
  return [...read.stepCommands, ...read.commands];
}

/** Index (in commandsOf) of the set-word the instrument column shows: the last one to field 0. */
function instrumentCommand(cmds: JoSetWord[]): number {
  for (let i = cmds.length - 1; i >= 0; i--) if (cmds[i].field === 0) return i;
  return -1;
}

const isNote = (read: JoRowRead) => read.a < 0x7e;

/** What the driver adds to the row's note, signed. */
export const joTranspose = (read: JoRowRead): number => (read.transpose << 24) >> 24;

/** The set-words of a row as effects, in file order, without the instrument. */
function storedEffects(read: JoRowRead): JoStoredEffect[] {
  const cmds = commandsOf(read);
  const ins = instrumentCommand(cmds);
  return cmds.flatMap((c, i): JoStoredEffect[] => {
    if (i === ins) return [];
    const fx = JO_FIELD_FX[c.field];
    if (fx === undefined) {
      return [
        { fx: JO_FX.field, at: c.at, value: c.field, fixed: 'the field a set-word names cannot change; only its value (Y)' },
        { fx: JO_FX.value, at: c.at + 1, value: c.value },
      ];
    }
    return [{ fx, at: c.at + 1, value: c.value, ...(fx === JO_FX.repeat ? { fixed: 'another repeat count would move every later row of the voice' } : {}) }];
  });
}

export function joCell(read: JoRowRead | undefined): TrackerCell {
  const cell = joEmptyCell();
  if (!read) return cell;
  const effects: JoEffect[] = [];
  if (read.a === 0x7f) cell.note = JO_NOTE_CUT;
  else if (read.a === 0x7e) cell.note = JO_NOTE_OFF;
  else {
    cell.note = joTypedNote(read.a);
    cell.period = joPeriod((read.a + read.transpose) & 0x7f);
    if (!cell.note) effects.push([JO_FX.rawNote, read.a]);
  }
  if (read.b & 0x80) effects.push([JO_FX.tie, 0]);
  const cmds = commandsOf(read);
  const ins = instrumentCommand(cmds);
  if (ins >= 0) cell.instrument = cmds[ins].value + 1;
  joSetEffects(cell, [...effects, ...storedEffects(read).map((e): JoEffect => [e.fx, e.value])]);
  return cell;
}

/**
 * The byte writes that make `read`'s file row say what `cell` says, or why the row cannot say it.
 * `sharers`: every read of the same file row (the note must have a pitch under each one's transpose).
 */
export function joEdit(read: JoRowRead, cell: TrackerCell, sharers: JoRowRead[], playable: (instrument: number) => boolean): JoEdit {
  const no = (refusal: string): JoEdit => ({ patches: [], refusal });
  const shown = joEffectsOf(cell);
  const fx = joEffectEdit(storedEffects(read), shown.filter(([t]) => t !== JO_FX.tie && t !== JO_FX.rawNote));
  if (fx.refusal) return fx;
  const patches = [...fx.patches];

  const raw = shown.find(([t]) => t === JO_FX.rawNote)?.[1];
  let a: number;
  if (cell.note === JO_NOTE_CUT) a = 0x7f;
  else if (cell.note === JO_NOTE_OFF) a = 0x7e;
  else {
    const index = joIndexOf(cell.note);
    if (index === null && raw === undefined) return no('a stored row always has a note, a rest or a release; it can be changed, not removed');
    if (raw !== undefined && !(isNote(read) && joTypedNote(read.a) === 0)) return no('type the note in the note column');
    a = index ?? raw!;
    if (a < 0 || a >= 0x7e) return no('the player has no pitch for this note');
    const why = a === read.a ? null : joNoteRefusal(a, sharers.map(joTranspose));
    if (why) return no(why);
  }
  if (a !== read.a) patches.push([read.noteAt, a]);
  const tied = shown.some(([t]) => t === JO_FX.tie);
  if (tied !== ((read.b & 0x80) !== 0)) patches.push([read.noteAt + 1, read.b ^ 0x80]);

  const cmds = commandsOf(read);
  const ins = instrumentCommand(cmds);
  const stored = ins >= 0 ? cmds[ins].value + 1 : 0;
  const why = joInstrumentRefusal(cell.instrument, stored, playable);
  if (why) return no(why);
  if (cell.instrument !== stored) patches.push([cmds[ins].at + 1, cell.instrument - 1]);
  return { patches, refusal: null };
}

/** Every byte a cell of this row can write. */
export function joBytes(read: JoRowRead): number[] {
  return [read.noteAt, read.noteAt + 1, ...commandsOf(read).map((c) => c.at + 1)];
}

/** The row as it reads with other bytes in the module. */
export function joWithBytes(read: JoRowRead, bytes: ReadonlyMap<number, number>): JoRowRead {
  const set = (c: JoSetWord): JoSetWord => ({ ...c, value: bytes.get(c.at + 1) ?? c.value });
  return {
    ...read, a: bytes.get(read.noteAt) ?? read.a, b: bytes.get(read.noteAt + 1) ?? read.b,
    commands: read.commands.map(set), stepCommands: read.stepCommands.map(set),
  };
}
