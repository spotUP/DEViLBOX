/**
 * rolGrid.ts - Visual Composer song (.rol): one grid row per player update, one column per voice, as AdPlug 2.4 rol.cpp
 * reads and plays the file (CrolPlayer::load, update and UpdateVoice).
 *
 * - Every voice stores a run of notes (number, duration) and separate lists of instrument, volume and pitch events, each
 *   with its own time. A cell shows what the player does in that update; an event the player never reaches has no cell.
 * - Stored number 0 is a rest and shows as note off. The player sounds number n at MIDI pitch n, so nothing is transposed.
 * - The last note of a voice ends without a stored byte: that note off can be seen, not changed.
 * - Edits are written over the bytes the cell was read from. A note inside a held note or a new event needs bytes the
 *   file does not have and is refused with the reason.
 * - `missing`: instruments the bank does not have. The player gives them silent registers; such a song is read-only.
 */
import type { Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { midiToNoteValue, NOTE_OFF_VALUE, noteValueToMidi } from '@/lib/tracker/noteValue';
import { CMF_EFFECT_GLYPH, CMF_FX } from './cmfEffectGlyphs';
import { streamPatterns } from './cmfGrid';
import { joEffectsOf, joEmptyCell, joInstrumentRefusal, joLayout, joSetEffects, type JoEdit, type JoEffect } from './jesperOlsenCells';

export const ROL_FORMAT_ID = 'visualComposer';
export const ROL_NO_BEND = 0x2000;
const VOICES = 201, NAME_BYTES = 9;
/** The player's pitch table ends 95 semitones above number 12; below 12 every number sounds like 12. */
const LOWEST = 12, HIGHEST = 107;
const DRUMS = ['Bass drum', 'Snare drum', 'Tom-tom', 'Cymbal', 'Hi-hat'];

export interface RolHeader { ticksPerBeat: number; basicTempo: number; rhythm: boolean; numVoices: number }
interface RolEvent { time: number; at: number }
interface RolVoice { notes: Array<{ at: number; duration: number }>; instruments: RolEvent[]; volumes: RolEvent[]; pitches: RolEvent[] }
type ReadByte = (offset: number) => number;
/** What the player does for one voice in one update: file offsets, -1 where nothing is stored. */
interface RolRow { note: number; end: boolean; instrument: number; volume: number; pitch: number; tempo: number; read: ReadByte }
export interface RolGrid {
  patterns: Pattern[];
  layout: UADEPatternLayout;
  header: RolHeader;
  /** Instrument names in the order the player loads them; a cell's instrument number is the place in this list, from 1. */
  instruments: string[];
  /** Names the bank does not have. */
  missing: string[];
  rowCount: number;
}

export const isRolFile = (b: Uint8Array, filename: string): boolean =>
  /\.rol$/i.test(filename) && b.length > VOICES && b[0] === 0 && b[1] === 0 && b[2] === 4 && b[3] === 0;

const scratch = new DataView(new ArrayBuffer(4));
const floatAt = (read: ReadByte, at: number): number => {
  for (let i = 0; i < 4; i++) scratch.setUint8(i, read(at + i));
  return scratch.getFloat32(0, true);
};
const floatBytes = (at: number, value: number): Array<[number, number]> => {
  scratch.setFloat32(0, value, true);
  return [0, 1, 2, 3].map((i): [number, number] => [at + i, scratch.getUint8(i)]);
};
const wordAt = (read: ReadByte, at: number): number => (read(at) | read(at + 1) << 8) << 16 >> 16;
const nameAt = (read: ReadByte, at: number): string => {
  let s = '';
  for (let i = 0; i < NAME_BYTES - 1 && read(at + i); i++) s += String.fromCharCode(read(at + i));
  return s;
};

/** The volume byte and the 14-bit pitch bend the player makes of the stored floats, and a float that gives them back. */
const volumeOf = (multiplier: number): number => Math.trunc(Math.fround(127 * multiplier)) & 0xff;
const volumeFloat = (volume: number): number => (volume === 127 ? 1 : (volume + 0.5) / 127);
const bendOf = (variation: number): number => (variation === 1 ? ROL_NO_BEND : Math.trunc(Math.fround(8191 * variation)) & 0xffff);
const bendFloat = (bend: number): number => (bend === ROL_NO_BEND ? 1 : (bend + 0.5) / 8191);
/** The tempo multiplier in 1/256 steps, the resolution of its two effect bytes. */
const tempoOf = (multiplier: number): number => Math.max(0, Math.min(0xffff, Math.round(multiplier * 256)));

function readRol(b: Uint8Array): { header: RolHeader; tempos: RolEvent[]; voices: RolVoice[]; rowCount: number } | null {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = VOICES;
  const list = (size: number): RolEvent[] => {
    const count = view.getUint16(p, true);
    p += 2;
    return Array.from({ length: count }, () => { const e = { time: view.getInt16(p, true), at: p + 2 }; view.getUint8(p + size - 1); p += size; return e; });
  };
  try {
    const rhythm = b[53] === 0, numVoices = rhythm ? 11 : 9;
    const header: RolHeader = { ticksPerBeat: view.getUint16(44, true), basicTempo: view.getFloat32(197, true), rhythm, numVoices };
    const tempos = list(6);
    let last = 0;
    const voices = Array.from({ length: numVoices }, (): RolVoice => {
      p += 15;
      const end = view.getInt16(p, true), notes: RolVoice['notes'] = [];
      p += 2;
      last = Math.max(last, end);
      if (end !== 0) {
        let total = 0;
        do { const duration = view.getInt16(p + 2, true); notes.push({ at: p, duration }); total += duration; p += 4; } while (total < end);
      }
      p += 15;
      const instruments = list(14);
      p += 15;
      const volumes = list(6);
      p += 15;
      return { notes, instruments, volumes, pitches: list(6) };
    });
    return { header, tempos, voices, rowCount: last + 1 };
  } catch (e) {
    if (e instanceof RangeError) return null; // the file ends inside a list
    throw e;
  }
}

/** One voice as UpdateVoice plays it: an event list stops for good at an event whose time has gone by. */
function playVoice(v: RolVoice, rowCount: number, read: ReadByte): Array<RolRow | undefined> {
  const rows = new Array<RolRow | undefined>(rowCount);
  if (v.notes.length === 0) return rows;
  let instrument = 0, volume = 0, pitch = 0, note = 0, held = 0, length = 0, force = true;
  for (let tick = 0; tick < rowCount; tick++) {
    const row: RolRow = { note: -1, end: false, instrument: -1, volume: -1, pitch: -1, tempo: -1, read };
    if (v.instruments[instrument]?.time === tick) row.instrument = v.instruments[instrument++].at;
    if (v.volumes[volume]?.time === tick) row.volume = v.volumes[volume++].at;
    if (force || held > length - 1) {
      if (tick !== 0) note++;
      if (note < v.notes.length) {
        row.note = v.notes[note].at;
        length = v.notes[note].duration;
        held = 0;
        force = false;
      } else row.end = true;
    }
    if (!row.end && v.pitches[pitch]?.time === tick) row.pitch = v.pitches[pitch++].at;
    held++;
    if (row.end || row.note >= 0 || row.instrument >= 0 || row.volume >= 0 || row.pitch >= 0) rows[tick] = row;
    if (row.end) break;
  }
  return rows;
}

const effectsOf = (row: RolRow): JoEffect[] => {
  const out: JoEffect[] = [], { read } = row;
  if (row.note >= 0) {
    const number = wordAt(read, row.note);
    if (number !== 0 && !midiToNoteValue(number)) out.push([CMF_FX.noteByte, number & 0xff]);
  }
  if (row.volume >= 0) out.push([CMF_FX.channelVolume, volumeOf(floatAt(read, row.volume))]);
  if (row.pitch >= 0) { const bend = bendOf(floatAt(read, row.pitch)); out.push([CMF_FX.bendHigh, bend >> 7 & 0xff], [CMF_FX.bendLow, bend & 0x7f]); }
  if (row.tempo >= 0) { const tempo = tempoOf(floatAt(read, row.tempo)); out.push([CMF_FX.tempoWhole, tempo >> 8], [CMF_FX.tempoPart, tempo & 0xff]); }
  return out;
};

/** `bankNames`: the instruments of the bank the player uses, or null when there is no bank to look in. */
export function rolGrid(data: Uint8Array, filename: string, bankNames: ReadonlySet<string> | null): RolGrid | null {
  const song = isRolFile(data, filename) ? readRol(data) : null;
  if (!song) return null;
  const { header, voices, rowCount } = song, { numVoices } = header;
  const read: ReadByte = (o) => data[o] ?? 0;
  const rows = voices.map((v) => playVoice(v, rowCount, read));
  let next = 0;
  for (let tick = 0; tick < rowCount && next < song.tempos.length; tick++) {
    if (song.tempos[next].time !== tick) continue;
    (rows[0][tick] ??= { note: -1, end: false, instrument: -1, volume: -1, pitch: -1, tempo: -1, read }).tempo = song.tempos[next++].at;
  }

  const instruments: string[] = [], nameBytes: number[][] = [];
  const indexOf = (name: string): number => instruments.findIndex((n) => n.toLowerCase() === name.toLowerCase());
  for (const v of voices) for (const { at } of v.instruments) {
    const name = nameAt(read, at);
    if (indexOf(name) >= 0) continue;
    instruments.push(name);
    nameBytes.push(Array.from({ length: NAME_BYTES }, (_, i) => read(at + i)));
  }
  const missing = bankNames ? instruments.filter((n) => !bankNames.has(n.toLowerCase())) : instruments;
  const locked = rolReadOnlyReason(bankNames !== null, missing);

  const cell = (row: RolRow): TrackerCell => {
    const c = joEmptyCell();
    if (row.end) c.note = NOTE_OFF_VALUE;
    else if (row.note >= 0) { const number = wordAt(row.read, row.note); c.note = number === 0 ? NOTE_OFF_VALUE : midiToNoteValue(number); }
    if (row.instrument >= 0) c.instrument = indexOf(nameAt(row.read, row.instrument)) + 1;
    joSetEffects(c, effectsOf(row));
    return c;
  };

  const edit = (row: RolRow, shown: TrackerCell): JoEdit => {
    const was = cell(row), patches: Array<[number, number]> = [];
    const refuse = (refusal: string): JoEdit => ({ patches: [], refusal });
    const stored = effectsOf(row), effects = joEffectsOf(shown);
    const changed = shown.note !== was.note || shown.instrument !== was.instrument || JSON.stringify(effects) !== JSON.stringify(stored);
    if (!changed) return { patches, refusal: null };
    if (locked) return refuse(locked);

    // A number above the grid is an effect; typing a note takes its place.
    const high = stored[0]?.[0] === CMF_FX.noteByte ? stored[0] : null;
    const keepsHigh = high !== null && effects[0]?.[0] === CMF_FX.noteByte;
    if (keepsHigh && effects[0][1] !== high[1]) return refuse('this number is above the notes the player has; type a note instead');
    if (keepsHigh && shown.note) return refuse('clear the N value before a note is typed here');
    const before = high ? stored.slice(1) : stored, after = keepsHigh ? effects.slice(1) : effects;
    if (before.length !== after.length || before.some(([t], i) => t !== after[i][0])) {
      const names = before.map(([t]) => CMF_EFFECT_GLYPH[t]).join(' ');
      return refuse(names ? `this row stores the effects ${names} and has no room for others; only their values can change` : 'this row stores no effect and has no room for one');
    }

    if (shown.note !== was.note || (high && !keepsHigh)) {
      if (row.end) return refuse('the voice ends here; the song stores no byte for this note off');
      if (row.note < 0) return refuse('the voice holds the note above here; the song stores no byte for this place');
      const number = shown.note === 0 || shown.note === NOTE_OFF_VALUE ? 0 : noteValueToMidi(shown.note);
      if (number === null || (number !== 0 && (number < LOWEST || number > HIGHEST))) return refuse('the player has no pitch for this note');
      patches.push([row.note, number], [row.note + 1, 0]);
    }
    if (shown.instrument !== was.instrument) {
      const refusal = joInstrumentRefusal(shown.instrument, was.instrument, (i) => i <= instruments.length);
      if (refusal) return refuse(refusal);
      nameBytes[shown.instrument - 1].forEach((v, i) => patches.push([row.instrument + i, v]));
    }
    const value = (list: JoEffect[], id: number): number => list.find(([t]) => t === id)?.[1] ?? 0;
    const differs = (...ids: number[]): boolean => ids.some((id) => value(before, id) !== value(after, id));
    if (differs(CMF_FX.channelVolume)) {
      const volume = value(after, CMF_FX.channelVolume);
      if (volume > 0x7f) return refuse('the volume goes from 00 to 7F');
      patches.push(...floatBytes(row.volume, volumeFloat(volume)));
    }
    if (differs(CMF_FX.bendHigh, CMF_FX.bendLow)) {
      const bendHigh = value(after, CMF_FX.bendHigh), bendLow = value(after, CMF_FX.bendLow);
      if (bendHigh > 0x7f || bendLow > 0x7f) return refuse('a pitch bend is two values from 00 to 7F');
      patches.push(...floatBytes(row.pitch, bendFloat(bendHigh << 7 | bendLow)));
    }
    if (differs(CMF_FX.tempoWhole, CMF_FX.tempoPart)) {
      const tempo = value(after, CMF_FX.tempoWhole) << 8 | value(after, CMF_FX.tempoPart);
      if (tempo === 0) return refuse('the song would stand still at tempo 0');
      patches.push(...floatBytes(row.tempo, tempo / 256));
    }
    return { patches: patches.filter(([at, v]) => row.read(at) !== v), refusal: null };
  };

  const layout = joLayout<RolRow>({
    formatId: ROL_FORMAT_ID, numChannels: numVoices, numPatterns: Math.ceil(rowCount / 64), moduleSize: data.length, gridRows: rowCount,
    rowAt: (g, ch) => rows[ch]?.[g],
    noteAt: (row) => (row.note >= 0 ? row.note : Math.max(row.instrument, row.volume, row.pitch, row.tempo)),
    bytesOf: (row) => ([[row.note, 2], [row.instrument, NAME_BYTES], [row.volume, 4], [row.pitch, 4], [row.tempo, 4]] as const)
      .flatMap(([at, n]) => (at < 0 ? [] : Array.from({ length: n }, (_, i) => at + i))),
    withBytes: (row, bytes) => ({ ...row, read: (o) => bytes.get(o) ?? row.read(o) }),
    cell, edit, transpose: () => 0,
  });
  const voiceName = (ch: number): string => (header.rhythm && ch >= 6 ? DRUMS[ch - 6] : `Voice ${ch + 1}`);
  const patterns = streamPatterns(rowCount, numVoices, (g, ch) => { const row = rows[ch][g]; return row && cell(row); }, voiceName, filename, instruments.length);
  return { patterns, layout, header, instruments, missing, rowCount };
}

/** Why a song cannot be edited, or null. */
export function rolReadOnlyReason(hasBank: boolean, missing: string[]): string | null {
  if (!hasBank) return 'The instrument bank of this song is missing. The song is read-only.';
  if (missing.length === 0) return null;
  return `The instrument bank does not have ${missing.join(', ')}. ${missing.length === 1 ? 'That instrument is' : 'Those instruments are'} silent, and the song is read-only.`;
}
