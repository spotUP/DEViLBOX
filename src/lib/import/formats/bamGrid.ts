/**
 * bamGrid.ts - Bob's Adlib Music (.bam): the tracker grid is the command stream as the player that sounds it reads it,
 * wasm/chip-players/adplug-wasm/adplug-adplug-2.4/src/bam.cpp (CbamPlayer, 25 updates a second). This decodes, it makes no sound.
 *
 * - 'CBMF', then commands: a byte from 128 up waits; below that the high digit is the command and the low digit the voice or
 *   label: 0 end, 1 start note, 2 stop note, 3 define the voice's instrument (11 register bytes), 5 label, 6 jump, 7 end of chorus.
 *   Voices above 9 and all other commands are skipped.
 * - One grid row is one player update, one column one voice. Loops and choruses are written out as they play, up to where the
 *   song first ends or starts over, so one stored note can show in several rows; an edit changes all of them.
 * - Cell: the stored note (its number is the MIDI note; one above B-7 has no note name and shows as its number, N) and the instrument the voice has then. An instrument is a different set
 *   of register bytes; choosing another one copies its bytes over the definition the note uses, so every note of that definition
 *   follows. A removed note becomes two commands the player skips. No edit moves another note; without a note, one before it that
 *   the song does not stop sounds on.
 */
import type { Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { midiToNoteValue, noteValueToMidi } from '@/lib/tracker/noteValue';
import { JO_NOTE_OFF, JO_ROWS_PER_PATTERN, joEffectEdit, joEffectsOf, joEmptyCell, joInstrumentRefusal, joLayout, joSetEffects, type JoEdit, type JoStoredEffect } from './jesperOlsenCells';
import { CMF_FX } from './cmfEffectGlyphs';
import { streamPatterns } from './cmfGrid';

export const BAM_FORMAT_ID = 'bobsAdLib';
export const BAM_VOICES = 9;
const START = 4, REGISTERS = 11;
/** A command the player skips. */
const SKIPPED = 0x40;
/** The songs in public/data/songs play fewer than 20000 updates; a song that never ends is cut here, a player that hangs too. */
const MAX_UPDATES = 200000, MAX_COMMANDS = 100000;

export const isBamFile = (b: Uint8Array): boolean => b.length > START && String.fromCharCode(...b.subarray(0, START)) === 'CBMF';

export interface BamNote {
  /** File offset of the note byte; the command byte is the one before. */
  at: number;
  note: number;
  column: number;
  start: number;
  end: number;
  ended: boolean;
  /** File offset of the 11 register bytes the voice has, -1 when the song defined none yet. */
  sound: number;
}
export interface BamStream { notes: BamNote[]; sounds: Array<{ at: number; column: number; update: number }>; updates: number }

/** Walk the stream to its first end, as rewind() and update() do. */
export function walkBam(b: Uint8Array): BamStream {
  const notes: BamNote[] = [], sounds: BamStream['sounds'] = [];
  const labels = Array.from({ length: 16 }, (_, i) => ({ target: START, defined: i === 0, count: 255 }));
  const voices = Array.from({ length: BAM_VOICES }, () => ({ sound: -1, playing: null as BamNote | null }));
  let pos = START, update = 1, chorus = false, back = START, ended = false;
  const stop = (c: number): void => {
    const n = voices[c].playing;
    if (n) { n.end = update; n.ended = true; }
    voices[c].playing = null;
  };
  while (!ended && update < MAX_UPDATES) {
    for (let guard = 0; !ended && b[pos] < 128; guard++) {
      const c = b[pos] & 15, label = labels[c];
      switch (b[pos] >> 4) {
        case 0: ended = true; break;
        case 1:
          if (c < BAM_VOICES && pos + 1 < b.length) {
            stop(c);
            voices[c].playing = { at: pos + 1, note: b[pos + 1], column: c, start: update, end: -1, ended: false, sound: voices[c].sound };
            notes.push(voices[c].playing!);
          }
          pos += 2;
          break;
        case 2: if (c < BAM_VOICES) stop(c); pos++; break;
        case 3:
          if (c < BAM_VOICES && pos + REGISTERS < b.length) sounds.push({ at: voices[c].sound = pos + 1, column: c, update });
          pos += 1 + REGISTERS;
          break;
        case 5: label.target = ++pos; label.defined = true; break;
        case 6: {
          const times = b[pos + 1];
          if (!label.defined || times === 254) ended = true;
          else if (times === 255 && !chorus) { chorus = true; back = pos + 2; pos = label.target; }
          else if (times === 255 || times === 0) pos += 2;
          else if (!label.count) { label.count = 255; pos += 2; }
          else { label.count = label.count < 255 ? label.count - 1 : times - 1; pos = label.target; }
          break;
        }
        case 7: if (chorus) { pos = back; chorus = false; } else pos++; break;
        default: pos++;
      }
      if (guard > MAX_COMMANDS) ended = true;
    }
    if (pos >= b.length) ended = true;
    if (!ended) update += b[pos++] - 126;
  }
  for (const n of notes) if (n.end < 0) n.end = update;
  return { notes, sounds, updates: update };
}

interface BamRow { note: BamNote | null; off: boolean; /** Offset of the registers the cell's instrument stands for, -1 for none. */ sound: number; instrument: number; effects: JoStoredEffect[] }

export interface BamGrid {
  patterns: Pattern[];
  layout: UADEPatternLayout;
  stream: BamStream;
  /** The registers of each instrument, 20 23 40 43 60 63 80 83 E0 E3 C0. */
  sounds: number[][];
  /** Notes no cell shows: another note took the voice in the same player update. */
  hidden: number;
}

const refuse = (refusal: string): JoEdit => ({ patches: [], refusal });

function cellOf(row: BamRow): TrackerCell {
  const cell = joEmptyCell();
  cell.note = row.note ? midiToNoteValue(row.note.note) : row.off ? JO_NOTE_OFF : 0;
  cell.instrument = row.instrument;
  joSetEffects(cell, row.effects.map((e) => [e.fx, e.value]));
  return cell;
}

export function bamGrid(data: Uint8Array, filename: string): BamGrid | null {
  if (!isBamFile(data)) return null;
  const stream = walkBam(data), gridRows = stream.updates + 1;
  // The player's table has 128 notes; it reads past it for any other byte.
  if (stream.notes.some((n) => n.note > 127)) return null;
  const registersAt = (at: number, read: (o: number) => number): number[] => Array.from({ length: REGISTERS }, (_, i) => read(at + i));
  const byteAt = (o: number): number => data[o];
  const numbers = new Map<string, number>(), sounds: number[][] = [];
  for (const { at } of stream.sounds) {
    const registers = registersAt(at, byteAt), key = registers.join();
    if (!numbers.has(key)) numbers.set(key, sounds.push(registers));
  }
  const numberOf = (at: number, read = byteAt): number => (at < 0 ? 0 : numbers.get(registersAt(at, read).join()) ?? 0);

  const rows = new Array<BamRow | undefined>(gridRows * BAM_VOICES);
  const at = (update: number, column: number): BamRow => (rows[update * BAM_VOICES + column] ??= { note: null, off: false, sound: -1, instrument: 0, effects: [] });
  let hidden = 0;
  for (const s of stream.sounds) Object.assign(at(s.update, s.column), { sound: s.at, instrument: numberOf(s.at) });
  for (const n of stream.notes) {
    const row = at(n.start, n.column);
    if (row.note) hidden++;
    Object.assign(row, { note: n, sound: n.sound, instrument: numberOf(n.sound) });
    row.effects = [];
    if (!midiToNoteValue(n.note)) row.effects.push({ fx: CMF_FX.noteByte, at: n.at, value: n.note, fixed: 'this effect only shows the stored note, which is above the notes of the grid' });
    if (n.ended && n.end === n.start) row.effects.push({ fx: CMF_FX.keyOff, at: n.at, value: 0, fixed: 'this effect only shows that the note ends where it starts' });
  }
  for (const n of stream.notes) if (n.ended && n.end > n.start) at(n.end, n.column).off = true;
  const rowAt = (g: number, ch: number): BamRow | undefined => rows[g * BAM_VOICES + ch];

  const edit = (row: BamRow, cell: TrackerCell): JoEdit => {
    const n = row.note, shown = cellOf(row), effects = joEffectsOf(cell);
    if (n && shown.note && !cell.note) {
      if (cell.instrument && cell.instrument !== shown.instrument) return refuse('remove the note without changing its instrument');
      return { patches: [[n.at - 1, SKIPPED], [n.at, SKIPPED]], refusal: null };
    }
    const patches: Array<[number, number]> = [];
    if (cell.note !== shown.note) {
      const midi = noteValueToMidi(cell.note);
      if (!n) return refuse('the song starts no note at this place');
      if (!shown.note) return refuse('the stored note is above the notes of the grid');
      if (midi === null) return refuse('a note ends where its stop command is stored; this place holds a note');
      patches.push([n.at, midi]);
    }
    const instrument = joInstrumentRefusal(cell.instrument, shown.instrument, (i) => i >= 1 && i <= sounds.length);
    if (instrument) return refuse(instrument);
    if (cell.instrument !== shown.instrument) sounds[cell.instrument - 1].forEach((v, i) => patches.push([row.sound + i, v]));
    const values = joEffectEdit(row.effects, effects);
    return values.refusal ? refuse(values.refusal) : { patches, refusal: null };
  };

  const layout = joLayout<BamRow>({
    formatId: BAM_FORMAT_ID, numChannels: BAM_VOICES, numPatterns: Math.ceil(gridRows / JO_ROWS_PER_PATTERN), moduleSize: data.length, gridRows, rowAt,
    noteAt: (row) => row.note?.at ?? row.sound,
    bytesOf: (row) => [...(row.note ? [row.note.at - 1, row.note.at] : []), ...(row.sound < 0 ? [] : Array.from({ length: REGISTERS }, (_, i) => row.sound + i))],
    withBytes: (row, bytes) => {
      const n = row.note;
      if (n && bytes.get(n.at - 1) === SKIPPED) return { ...row, note: null, off: false, instrument: 0, effects: [] };
      return { ...row, note: n && { ...n, note: bytes.get(n.at) ?? n.note }, instrument: numberOf(row.sound, (o) => bytes.get(o) ?? data[o]) };
    },
    cell: cellOf, edit,
    transpose: () => 0,
  });
  const patterns = streamPatterns(gridRows, BAM_VOICES, (g, ch) => { const row = rowAt(g, ch); return row && cellOf(row); },
    (ch) => `Voice ${ch + 1}`, filename, sounds.length);
  return { patterns, layout, stream, sounds, hidden };
}
