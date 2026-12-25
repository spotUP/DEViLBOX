/**
 * ksmGrid.ts - Ken Silverman song (.ksm): the tracker grid is the note list as the player that sounds it reads it,
 * wasm/chip-players/adplug-wasm/adplug-adplug-2.4/src/ksm.cpp (CksmPlayer, 240 updates a second). This decodes, it makes no sound.
 *
 * - File: 16 bytes each of instrument, quantisation, voice count (byte 32), unused, and volume (byte 64) of the 16 tracks, the
 *   number of notes, then one 32-bit word per note: pitch (bits 0-5), type (6-7: 0 off, 1 normal, 2 quieter, 3 louder), track
 *   (8-11), time (12 up).
 * - A track owns the voices its count hands out. A note takes the track's voice that started longest ago, a note off ends the
 *   first voice of the track with that pitch. Tracks 11-15 are the five drums; they have no note off.
 * - Every time but the first is rounded to the track's quantisation, so the updates that do anything lie a whole number of
 *   `ticksPerRow` apart. One grid row is that many updates and one column is one voice or drum.
 * - Cell: the stored pitch, the track's instrument, the type (V01-V03) and the track's volume (L). Instrument and volume are one
 *   byte per track, so changing one changes every note of the track. A removed note becomes a note off that ends nothing.
 *   A note edit is walked again and refused when any other note would start or end differently (streamRefusal).
 * - The sounds are records of the instrument file insts.dat, which an edit never changes.
 */
import type { Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { midiToNoteValue, noteValueToMidi } from '@/lib/tracker/noteValue';
import { JO_NOTE_OFF, JO_ROWS_PER_PATTERN, joEffectEdit, joEffectsOf, joEmptyCell, joInstrumentRefusal, joLayout, joSetEffects, type JoEdit, type JoStoredEffect } from './jesperOlsenCells';
import { CMF_FX } from './cmfEffectGlyphs';
import { CMF_DRUMS, notesNotPlayed, streamPatterns, streamRefusal, type GridPlace } from './cmfGrid';

export const KSM_FORMAT_ID = 'kenSilverman';
export const KSM_UPDATES_PER_SECOND = 240;
const TRACKS = 16, QUANTISE = 16, VOICES = 32, VOLUME = 64, COUNT = 80, NOTES = 82;
const FIRST_DRUM = 11;
/** Pitch 1 is the chip's 65 Hz (C-2) and 62 its highest; 0 is silent, and the player has no entry 63. */
const MIDI_OF_PITCH_0 = 35, HIGHEST_PITCH = 62;
/** A note off no voice can match. */
const REMOVED = 0x3f;
/** The player takes two octaves off the bass drum, the snare drum and the hi-hat. */
const drumTranspose = (track: number): number => (track === 11 || track === 12 || track === 15 ? -24 : 0);

const BANK_RECORD = 33, BANK_RECORDS = 256;
/** Bytes of a record in the register order 20 23 40 43 60 63 80 83 E0 E3 C0. */
const RECORD = [5, 0, 6, 1, 7, 2, 8, 3, 9, 4, 10];

export interface KsmSound { name: string; registers: number[] }

/** The 256 sounds of insts.dat, or null when it is cut short. */
export function readKsmBank(b: Uint8Array): KsmSound[] | null {
  if (b.length < BANK_RECORD * BANK_RECORDS) return null;
  return Array.from({ length: BANK_RECORDS }, (_, i) => {
    const r = b.subarray(i * BANK_RECORD, (i + 1) * BANK_RECORD);
    return { name: String.fromCharCode(...r.subarray(0, 20)).split('\0')[0].trim(), registers: RECORD.map((o) => r[20 + o]) };
  });
}

export interface KsmNote {
  /** File offset of the byte with the pitch and the type. */
  at: number;
  note: number;
  type: number;
  track: number;
  /** Grid column: the voice, or the drums behind the voices. */
  column: number;
  /** Player updates. */
  start: number;
  end: number;
  /** The byte of the note off that ends the note, -1 when another note cut it. */
  offAt: number;
  ended: boolean;
}

export interface KsmStream { notes: KsmNote[]; updates: number; ticksPerRow: number; voices: number; columns: number }

/** Walk the note list once, as rewind() and update() do. Null when the file is not such a song. */
export function walkKsm(b: Uint8Array): KsmStream | null {
  const count = b.length > NOTES ? b[COUNT] | b[COUNT + 1] << 8 : 0;
  if (!count || b.length < NOTES + count * 4) return null;
  const words = Array.from({ length: count }, (_, i) => {
    const at = NOTES + i * 4;
    return { at, low: b[at], track: b[at + 1] & 15, time: (b[at + 1] >> 4) + b[at + 2] * 16 + b[at + 3] * 4096 };
  });
  if (words.some((w) => !b[QUANTISE + w.track] || b[QUANTISE + w.track] > KSM_UPDATES_PER_SECOND)) return null;

  const drums = b[VOICES + FIRST_DRUM] !== 0, voices = drums ? 6 : 9;
  const owners: number[] = [];
  for (let t = 0; t < TRACKS; t++) for (let k = b[VOICES + t]; k > 0 && owners.length < voices; k--) owners.push(t);
  const state = Array.from({ length: voices }, (_, i) => ({ track: owners[i] ?? 0, note: 0, age: 0, playing: null as KsmNote | null }));

  const notes: KsmNote[] = [], first = words[0].time;
  let update = 1, stop = first - 1, step = 0, second = 0;
  const finish = (v: typeof state[number], offAt: number): void => {
    if (v.playing) Object.assign(v.playing, { end: update, offAt, ended: true });
    v.playing = null;
  };
  words.forEach((w, i) => {
    if (i > 0) {
      const quantum = Math.floor(KSM_UPDATES_PER_SECOND / b[QUANTISE + w.track]);
      stop = Math.floor((w.time + (quantum >> 1)) / quantum) * quantum;
      const next = Math.max(update, stop - first + 1);
      // Greatest common divisor of the distances; the first note is played before its time is rounded, so it does not count.
      if (update > 1) for (let a = next - update; a > 0;) [step, a] = [a, step % a];
      second ||= next > 1 ? next : 0;
      update = next;
    }
    const note = w.low & 63, type = w.low >> 6;
    if (type === 0) {
      const v = state.find((s) => s.note === note && s.track === w.track);
      if (v) { finish(v, w.at); v.note = 0; v.age = 0; }
      return;
    }
    const n: KsmNote = { at: w.at, note, type, track: w.track, column: 0, start: update, end: -1, offAt: -1, ended: false };
    if (w.track >= FIRST_DRUM) {
      if (!drums) return;
      n.column = voices + w.track - FIRST_DRUM;
      n.end = update;
      notes.push(n);
      return;
    }
    let oldest = -1, age = 0;
    state.forEach((s, v) => { const a = (stop - s.age) >>> 0; if (s.track === w.track && a >= age) { age = a; oldest = v; } });
    if (oldest < 0) return;
    const v = state[oldest];
    finish(v, -1);
    Object.assign(v, { note, age: stop, playing: n });
    n.column = oldest;
    notes.push(n);
  });
  for (const n of notes) if (n.end < 0) n.end = update;
  // The largest row length that also keeps the first note, always played in update 1, in a row of its own.
  let ticksPerRow = Math.max(1, Math.min(step, second));
  while (step % ticksPerRow) ticksPerRow--;
  return { notes, updates: update, ticksPerRow, voices, columns: voices + (drums ? 5 : 0) };
}

interface KsmRow { note: KsmNote | null; value: number; instrument: number; off: boolean; effects: JoStoredEffect[] }

export interface KsmGrid {
  patterns: Pattern[];
  layout: UADEPatternLayout;
  stream: KsmStream;
  /** The sounds of the tracks that play, in track order; instrument 1 is the first. */
  sounds: KsmSound[];
  /** Notes no cell shows: another note took the voice in the same player update. */
  hidden: number;
}

const refuse = (refusal: string): JoEdit => ({ patches: [], refusal });
const noteValue = (pitch: number): number => (pitch >= 1 && pitch <= HIGHEST_PITCH ? midiToNoteValue(pitch + MIDI_OF_PITCH_0) : 0);

function cellOf(row: KsmRow): TrackerCell {
  const cell = joEmptyCell();
  if (row.note) { cell.note = row.value; cell.instrument = row.instrument; } else if (row.off) cell.note = JO_NOTE_OFF;
  joSetEffects(cell, row.effects.map((e) => [e.fx, e.value]));
  return cell;
}

function rowsOf(data: Uint8Array, stream: KsmStream, instrumentOf: (track: number) => number): { rows: Array<KsmRow | undefined>; hidden: number } {
  const { ticksPerRow, columns } = stream, place = (update: number, n: KsmNote): number => Math.floor(update / ticksPerRow) * columns + n.column;
  const rows = new Array<KsmRow | undefined>((Math.floor(stream.updates / ticksPerRow) + 1) * columns);
  let hidden = 0;
  for (const n of stream.notes) {
    const i = place(n.start, n), value = noteValue(n.note);
    if (rows[i]) hidden++;
    const effects: JoStoredEffect[] = [{ fx: CMF_FX.velocity, at: n.at, value: n.type }, { fx: CMF_FX.channelVolume, at: VOLUME + n.track, value: data[VOLUME + n.track] }];
    if (!value) effects.push({ fx: CMF_FX.noteByte, at: n.at, value: n.note, fixed: 'this effect only shows the stored pitch, which is outside the notes the player has' });
    if (n.ended && n.end === n.start) effects.push({ fx: CMF_FX.keyOff, at: n.at, value: 0, fixed: 'this effect only shows that the note ends where it starts' });
    rows[i] = { note: n, value, instrument: instrumentOf(n.track), off: false, effects };
  }
  for (const n of stream.notes) if (n.ended) rows[place(n.end, n)] ??= { note: null, value: 0, instrument: 0, off: true, effects: [] };
  return { rows, hidden };
}

export function ksmGrid(data: Uint8Array, filename: string, insts: Uint8Array): KsmGrid | null {
  const stream = walkKsm(data), bank = readKsmBank(insts);
  if (!stream || !bank) return null;
  const { voices, columns } = stream;
  const records = [...new Set([...new Set(stream.notes.map((n) => n.track))].sort((a, b) => a - b).map((t) => data[t]))];
  const { rows, hidden } = rowsOf(data, stream, (track) => records.indexOf(data[track]) + 1);
  const gridRows = rows.length / columns;
  const rowAt = (g: number, ch: number): KsmRow | undefined => rows[g * columns + ch];

  const walked = (note: KsmNote, patches: Array<[number, number]>, removed: boolean): JoEdit => {
    const bytes = data.slice();
    for (const [o, v] of patches) bytes[o] = v;
    const refusal = streamRefusal(stream, walkKsm(bytes)!, note, removed);
    return refusal ? refuse(refusal.replace('MIDI channel', 'track')) : { patches, refusal: null };
  };

  const edit = (row: KsmRow, cell: TrackerCell): JoEdit => {
    const n = row.note, shown = cellOf(row), effects = joEffectsOf(cell);
    if (n && shown.note && !cell.note) {
      const kept = effects.length ? joEffectEdit(row.effects, effects) : null;
      if (kept?.refusal || kept?.patches.length || (cell.instrument && cell.instrument !== shown.instrument)) return refuse('remove the note without changing its instrument or effects');
      return walked(n, [[n.at, REMOVED]], true);
    }
    let pitch = n?.note ?? 0;
    if (cell.note !== shown.note) {
      const midi = noteValueToMidi(cell.note);
      if (!n) return refuse('the voice stops here; the song stores no note at this place');
      if (!shown.note) return refuse('the stored pitch is outside the notes the player has');
      if (midi === null) return refuse('a note ends where its note off is stored; this place holds a note');
      pitch = midi - MIDI_OF_PITCH_0;
      if (!noteValue(pitch)) return refuse('the player has no pitch for this note; it plays C-2 to C#7');
    }
    const instrument = joInstrumentRefusal(cell.instrument, shown.instrument, (i) => i >= 1 && i <= records.length);
    if (instrument) return refuse(instrument);
    const values = joEffectEdit(row.effects, effects);
    if (values.refusal) return refuse(values.refusal);
    if (!n) return { patches: [], refusal: null };
    const type = values.patches.find(([o]) => o === n.at)?.[1] ?? n.type, volume = values.patches.filter(([o]) => o !== n.at);
    if (type < 1 || type > 3) return refuse('the loudness of a note is 01 (normal), 02 (quieter) or 03 (louder)');
    if (volume.some(([, v]) => v > 0x3f)) return refuse('the volume of a track goes from 00 to 3F');
    const patches: Array<[number, number]> = [];
    if (pitch !== n.note || type !== n.type) patches.push([n.at, type << 6 | pitch]);
    if (pitch !== n.note) {
      if (n.offAt >= 0) patches.push([n.offAt, pitch]);
      const checked = walked(n, patches, false);
      if (checked.refusal) return checked;
    }
    if (cell.instrument !== shown.instrument) patches.push([n.track, records[cell.instrument - 1]]);
    return { patches: [...patches, ...volume], refusal: null };
  };

  const layout = joLayout<KsmRow>({
    formatId: KSM_FORMAT_ID, numChannels: columns, numPatterns: Math.ceil(gridRows / JO_ROWS_PER_PATTERN), moduleSize: data.length, gridRows, rowAt,
    noteAt: (row) => row.note?.at ?? -1,
    bytesOf: (row) => (row.note ? [row.note.at, row.note.track, VOLUME + row.note.track] : []),
    withBytes: (row, bytes) => {
      const n = row.note;
      if (!n) return row;
      const low = bytes.get(n.at) ?? data[n.at], volume = bytes.get(VOLUME + n.track);
      if (low < 0x40) return { ...row, note: null, effects: [] };
      return {
        ...row, note: { ...n, note: low & 63, type: low >> 6 }, value: noteValue(low & 63),
        instrument: records.indexOf(bytes.get(n.track) ?? data[n.track]) + 1,
        effects: row.effects.map((e) => (e.fixed ? e : { ...e, value: e.at === n.at ? low >> 6 : volume ?? e.value })),
      };
    },
    cell: cellOf, edit,
    transpose: (row) => (row.note ? drumTranspose(row.note.track) : 0),
  });

  const patterns = streamPatterns(gridRows, columns, (g, ch) => { const row = rowAt(g, ch); return row && cellOf(row); },
    (ch) => (ch >= voices ? CMF_DRUMS[ch - voices] : `Voice ${ch + 1}`), filename, records.length);
  return { patterns, layout, stream, sounds: records.map((r) => bank[r]), hidden };
}

/** The notes of the edited grid that `edited`, the song with all edits written, does not play as the grid shows (cmfNotesNotPlayed). */
export function ksmNotesNotPlayed(source: Uint8Array, edited: Uint8Array, patterns: readonly Pattern[]): GridPlace[] {
  const stream = walkKsm(source), now = walkKsm(edited);
  if (!stream || !now) return [];
  const shown = rowsOf(source, stream, () => 0).rows.map((row) => (row?.note && row.value ? row.note : undefined));
  return notesNotPlayed(shown, stream.columns, now.notes, noteValue, patterns);
}
