/**
 * lucasGrid.ts - LucasArts AdLib song (.laa): the tracker grid is the event stream as the player plays it
 * (lucasStream.ts), and every note of it is a stored event that an edit writes over.
 *
 * - One grid row is one player update and one column is one OPL voice, exactly as in cmfGrid.ts.
 * - Cell: the note the chip sounds (an octave below the stored MIDI number), the sound as an instrument number, and as
 *   effects the velocity, the volume controller in force and the byte of a note the grid cannot name.
 * - Instruments are the different sounds the stream loads, in the order the player meets them. Choosing another one copies
 *   its bytes over the message, record or program change this note's sound comes from, so every note of that sound follows.
 * - A removed note gets velocity 0. As with Creative Music Files, a note edit is walked again and refused when any other
 *   note would start or end differently.
 * - Sierra songs (.sci) are the same stream (lucasStream.ts). Their sounds come from the instrument file next to the song, which
 *   an edit never changes, and the player ignores velocity and volume, so the grid shows neither.
 */
import type { Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { midiToNoteValue, noteValueToMidi } from '@/lib/tracker/noteValue';
import { JO_NOTE_OFF, JO_ROWS_PER_PATTERN, joEffectEdit, joEffectsOf, joEmptyCell, joInstrumentRefusal, joLayout, joSetEffects, type JoEdit, type JoStoredEffect } from './jesperOlsenCells';
import { CMF_FX } from './cmfEffectGlyphs';
import { notesNotPlayed, streamPatterns, streamRefusal, type GridPlace } from './cmfGrid';
import {
  LUCAS_HIGHEST_NOTE, LUCAS_LOWEST_NOTE, LUCAS_VOICES, lucasSoundBytes, lucasSoundRegisters, readLucasHeader, readSierraBank, readSierraHeader, walkLucas,
  type LucasHeader, type LucasNote, type LucasSoundSource, type LucasStream,
} from './lucasStream';

export const LUCAS_FORMAT_ID = 'lucasArtsAdLib';
export const SIERRA_FORMAT_ID = 'sierraAdLib';
/** The player reads its frequency table 25 steps down, and the lowest entry is MIDI note 13 (17.3 Hz). */
const PLAYED_BELOW_STORED = 12;
/** Half steps between the stored and the sounding note: none in a Sierra song. */
const below = (header: LucasHeader): number => (header.sierra ? 0 : PLAYED_BELOW_STORED);

interface LucasRow {
  /** The note this cell starts, or null: a note off. */
  note: LucasNote | null;
  /** Its grid note, 0 when the grid cannot name it. */
  value: number;
  /** Number of the note's sound, from 1. */
  instrument: number;
  off: boolean;
  effects: JoStoredEffect[];
}

export interface LucasGrid {
  patterns: Pattern[];
  layout: UADEPatternLayout;
  stream: LucasStream;
  /** The registers of each instrument (lucasSoundRegisters). */
  sounds: number[][];
  /** Notes no cell shows: another note took the voice within the same player update. */
  hidden: number;
}

const refuse = (refusal: string): JoEdit => ({ patches: [], refusal });
/** The grid note of a stored note, 0 outside the notes the chip has and the grid can name. */
const noteValue = (stored: number, header: LucasHeader): number => {
  const sounding = stored - below(header);
  return sounding >= LUCAS_LOWEST_NOTE - PLAYED_BELOW_STORED && sounding <= LUCAS_HIGHEST_NOTE - PLAYED_BELOW_STORED ? midiToNoteValue(sounding) : 0;
};

function cellOf(row: LucasRow): TrackerCell {
  const cell = joEmptyCell();
  if (row.note) {
    cell.note = row.value;
    cell.instrument = row.instrument;
  } else if (row.off) cell.note = JO_NOTE_OFF;
  joSetEffects(cell, row.effects.map((e) => [e.fx, e.value]));
  return cell;
}

function rowsOf(data: Uint8Array, header: LucasHeader, stream: LucasStream, instrumentOf: (note: LucasNote) => number): { rows: Array<LucasRow | undefined>; hidden: number } {
  const rows = new Array<LucasRow | undefined>((stream.updates + 1) * LUCAS_VOICES);
  let hidden = 0;
  for (const n of stream.notes) {
    const i = n.start * LUCAS_VOICES + n.column;
    if (rows[i]) hidden++;
    const value = noteValue(n.note, header);
    const effects: JoStoredEffect[] = header.sierra ? [] : [{ fx: CMF_FX.velocity, at: n.at + 1, value: n.velocity }];
    if (n.volumeAt >= 0 && !header.sierra) effects.push({ fx: CMF_FX.channelVolume, at: n.volumeAt, value: data[n.volumeAt] });
    if (!value) effects.push({ fx: CMF_FX.noteByte, at: n.at, value: n.note, fixed: 'this effect only shows the stored note, which is outside the notes the chip has' });
    if (n.ended && n.end === n.start) effects.push({ fx: CMF_FX.keyOff, at: n.at, value: 0, fixed: 'this effect only shows that the note ends where it starts' });
    rows[i] = { note: n, value, instrument: instrumentOf(n), off: false, effects };
  }
  for (const n of stream.notes) if (n.ended) rows[n.end * LUCAS_VOICES + n.column] ??= { note: null, value: 0, instrument: 0, off: true, effects: [] };
  return { rows, hidden };
}

/** `patch` is the instrument file of a Sierra song; without it such a song has no grid. */
export function lucasGrid(data: Uint8Array, filename: string, patch?: Uint8Array): LucasGrid | null {
  const header = patch ? readSierraHeader(data) : readLucasHeader(data);
  const bank = patch ? readSierraBank(patch) : undefined;
  if (!header || bank === null) return null;
  const registersOf = (source: LucasSoundSource, read: (offset: number) => number): number[] => lucasSoundRegisters(source, read, bank);
  const stream = walkLucas(data, header);
  const byteAt = (o: number): number => data[o] ?? 0;
  const numbers = new Map<string, number>();
  const sounds: number[][] = [];
  for (const source of stream.sounds) {
    const registers = registersOf(source, byteAt), key = registers.join();
    if (key && !numbers.has(key)) numbers.set(key, sounds.push(registers));
  }
  const numberOf = (n: LucasNote, read: (offset: number) => number): number => numbers.get(registersOf(n.sound, read).join()) ?? 0;
  const { rows, hidden } = rowsOf(data, header, stream, (n) => numberOf(n, byteAt));
  const gridRows = stream.updates + 1;
  const rowAt = (g: number, ch: number): LucasRow | undefined => rows[g * LUCAS_VOICES + ch];

  const walked = (note: LucasNote, patches: Array<[number, number]>, removed: boolean): JoEdit => {
    const bytes = data.slice();
    for (const [o, v] of patches) bytes[o] = v;
    const refusal = streamRefusal(stream, walkLucas(bytes, header), note, removed);
    return refusal ? refuse(refusal) : { patches, refusal: null };
  };

  /** The bytes that give this note's sound the registers of another instrument. */
  const soundEdit = (n: LucasNote, instrument: number): JoEdit => {
    if (n.sound.kind === 'none') return refuse('the song stores no sound for this MIDI channel; the player uses its own first one');
    const key = sounds[instrument - 1].join();
    const from = stream.sounds.find((s) => s.kind === n.sound.kind && registersOf(s, byteAt).join() === key);
    if (!from) return refuse(n.sound.kind === 'program' ? 'this note plays a General MIDI program, and that instrument is not one' : 'this note plays a sound stored in the song, and that instrument is a General MIDI program');
    const source = lucasSoundBytes(from);
    return { patches: lucasSoundBytes(n.sound).map((o, i): [number, number] => [o, data[source[i]]]), refusal: null };
  };

  const edit = (row: LucasRow, cell: TrackerCell): JoEdit => {
    const n = row.note, shown = cellOf(row), effects = joEffectsOf(cell);
    if (n && shown.note && !cell.note) {
      const kept = effects.length ? joEffectEdit(row.effects, effects) : null;
      if (kept?.refusal || kept?.patches.length) return refuse('remove the note without changing its effects');
      return walked(n, [[n.at + 1, 0]], true);
    }
    const patches: Array<[number, number]> = [];
    if (cell.note !== shown.note) {
      const midi = noteValueToMidi(cell.note);
      if (!n) return refuse('the voice stops here; the song stores no note at this place');
      if (!shown.note) return refuse('the stored note is outside the notes the chip has');
      if (midi === null) return refuse('a note ends where its note off is stored; this place holds a note');
      const stored = midi + below(header);
      if (!noteValue(stored, header)) return refuse('the player has no pitch for this note; its lowest is C#0');
      patches.push([n.at, stored]);
      if (n.offAt >= 0) patches.push([n.offAt, stored]);
    }
    const instrument = joInstrumentRefusal(cell.instrument, shown.instrument, (i) => i >= 1 && i <= sounds.length);
    if (instrument) return refuse(instrument);
    const sound = n && cell.instrument !== shown.instrument ? soundEdit(n, cell.instrument) : null;
    if (sound?.refusal) return sound;
    const values = joEffectEdit(row.effects, effects);
    if (values.refusal) return refuse(values.refusal);
    if (values.patches.some(([, v]) => v > 0x7f)) return refuse('this value goes from 00 to 7F');
    if (values.patches.some(([o, v]) => n && o === n.at + 1 && v === 0)) return refuse('velocity 0 is a note off; remove the note instead');
    if (n && patches.length) {
      const checked = walked(n, patches, false);
      if (checked.refusal) return checked;
    }
    return { patches: [...patches, ...(sound?.patches ?? []), ...values.patches], refusal: null };
  };

  const layout = joLayout<LucasRow>({
    formatId: header.sierra ? SIERRA_FORMAT_ID : LUCAS_FORMAT_ID, numChannels: LUCAS_VOICES, numPatterns: Math.ceil(gridRows / JO_ROWS_PER_PATTERN), moduleSize: data.length, gridRows, rowAt,
    noteAt: (row) => row.note?.at ?? -1,
    bytesOf: (row) => (row.note ? [row.note.at, ...lucasSoundBytes(row.note.sound), ...row.effects.filter((e) => !e.fixed).map((e) => e.at)] : []),
    withBytes: (row, bytes) => (row.note ? {
      ...row,
      value: noteValue(bytes.get(row.note.at) ?? row.note.note, header),
      note: { ...row.note, note: bytes.get(row.note.at) ?? row.note.note },
      instrument: numberOf(row.note, (o) => bytes.get(o) ?? byteAt(o)),
      effects: row.effects.map((e) => (e.fixed ? e : { ...e, value: bytes.get(e.at) ?? e.value })),
    } : row),
    cell: cellOf, edit,
    transpose: () => 0,
  });

  const patterns = streamPatterns(gridRows, LUCAS_VOICES, (g, ch) => { const row = rowAt(g, ch); return row && cellOf(row); },
    (ch) => `Voice ${ch + 1}`, filename, sounds.length);
  return { patterns, layout, stream, sounds, hidden };
}

/** The notes of the edited grid that `edited`, the song with all edits written, does not play as the grid shows (cmfNotesNotPlayed). */
export function lucasNotesNotPlayed(source: Uint8Array, edited: Uint8Array, patterns: readonly Pattern[]): GridPlace[] {
  const header = readLucasHeader(source) ?? readSierraHeader(source);
  if (!header) return [];
  const shown = rowsOf(source, header, walkLucas(source, header), () => 0).rows.map((row) => (row?.note && row.value ? row.note : undefined));
  return notesNotPlayed(shown, LUCAS_VOICES, walkLucas(edited, header).notes, (stored) => noteValue(stored, header), patterns);
}
