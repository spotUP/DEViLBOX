/**
 * cmodGrid.ts - where the cells of AdPlug's module formats lie in their files, so an edit reaches the player.
 *
 * AdPlug loads these formats into one shared module player (protrack.cpp); the grid is read back from that player
 * (AdPlugWasmExtractor). This file adds the missing half: for each loader the place and the bytes of every cell, read
 * exactly as the loader reads them (amd.cpp, sa2.cpp, mtr.cpp, mad.cpp and dfm.cpp of AdPlug 2.4). LOUDNESS (lds.cpp) and
 * Beni Tracker (pis.cpp) have a player of their own and come through the same door; their files have no signature, so the
 * importer names them.
 *
 * - `cmodLayout` decodes every stored cell and compares it with the grid the player gave. One difference: no layout.
 * - A field that was not changed keeps its stored bits, also where the grid shows several of them alike (AMUSIC volumes that
 *   sound the same).
 * - A new effect is found by running every value the format can store through the loader's own conversion. No value gives
 *   the typed effect: the edit is refused. The bytes written are decoded again and must give the typed cell.
 */
import type { Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { NOTE_HIGHEST, NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { joEffectsOf } from './jesperOlsenCells';

/** A cell as the module player holds it; `param` is the two parameter digits in one byte. */
interface Held { note: number; inst: number; cmd: number; param: number }
/** What an edit changes, in the player's note numbers and the format's own effect numbers. `effect` null: no effect. */
interface Change { note?: number; inst?: number; effect?: readonly [number, number] | null }

interface CmodFile {
  formatId: string;
  label: string;
  patterns: number;
  rows: number;
  voices: number;
  /** Instruments a cell can name; 0: the format sets no instrument in a pattern. */
  instruments: number;
  cellBytes: number;
  /** The track a voice plays in a pattern, -1 when it has none. */
  track: (pattern: number, voice: number) => number;
  /** File offset of a stored row, -1 when the file holds no bytes for it. */
  at: (track: number, row: number) => number;
  size?: (at: number) => number;
  decode: (cell: Uint8Array) => Held;
  /** The effect numbers and the parameter count a cell has bits for, and what the loader makes of them. */
  commands: readonly number[];
  params: number;
  effect: (command: number, param: number) => [number, number];
  /** The cell's bytes with the change, or why the format cannot hold it. */
  encode: (cell: Uint8Array, change: Change) => number[] | string;
  /** The module with `cell` (from encode) put on a row that has no bytes. */
  insert?: (pattern: number, row: number, voice: number, cell: number[]) => Uint8Array | string;
  /** What the player adds to the stored note and instrument of a voice in a pattern. */
  transpose?: (pattern: number, voice: number) => { note: number; inst: number };
}

/** The name of an AdPlug song's format and its order list as loaded, for the exporter. */
export interface AdPlugLayoutInfo { label: string; positions: readonly number[] }
export const adplugLayoutInfo = new WeakMap<UADEPatternLayout, AdPlugLayoutInfo>();

const SIXTEEN = Array.from({ length: 16 }, (_, i) => i);
const EMPTY: Held = { note: 0, inst: 0, cmd: 0, param: 0 };
const PLAYER_NOTE_OFF = 127;
const word = (d: Uint8Array, at: number): number => d[at] | d[at + 1] << 8;
const text = (d: Uint8Array, at: number, n: number): string => String.fromCharCode(...d.subarray(at, at + n));
const splice = (d: Uint8Array, at: number, remove: number, put: ArrayLike<number>): Uint8Array => {
  const out = new Uint8Array(d.length - remove + put.length);
  out.set(d.subarray(0, at));
  out.set(put, at);
  out.set(d.subarray(at + remove), at + put.length);
  return out;
};
/** Octave digit and semitone digit 1-12, as AMUSIC, Master Tracker and Digital-FM store a note. */
const digits = (note: number): [number, number] => [Math.floor((note - 1) / 12), (note - 1) % 12 + 1];
const NO_NOTE_OFF = (label: string): string => `${label} has no note off`;

/** Three bytes in the order of Surprise! Adlib Tracker 2 from version 7: note and instrument bit 4, instrument and effect, parameter. */
const saPacked = {
  decode: (b: Uint8Array, effect: CmodFile['effect']): Held => {
    const [cmd, param] = effect(b[1] & 15, b[2]);
    return { note: b[0] >> 1, inst: (b[0] & 1) << 4 | b[1] >> 4, cmd, param };
  },
  encode: (b: Uint8Array, c: Change): number[] => {
    const inst = c.inst ?? ((b[0] & 1) << 4 | b[1] >> 4), [cmd, param] = c.effect === undefined ? [b[1] & 15, b[2]] : c.effect ?? [0, 0];
    return [(c.note ?? b[0] >> 1) << 1 | inst >> 4, (inst & 15) << 4 | cmd, param];
  },
};

const AMD_ORDER = 934, AMD_DATA = 1072, AMD_TRACKS = 576;
const AMD_COMMANDS = [0, 1, 2, 9, 17, 11, 13, 18, 3, 14];
/** amd.cpp convvol. */
const AMD_VOLUMES = [
  0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 9, 9, 0xa, 0xa, 0xb, 0xc, 0xc, 0xd, 0xe, 0xe, 0xf, 0x10, 0x10, 0x11,
  0x12, 0x13, 0x14, 0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e, 0x1f, 0x21, 0x22, 0x23, 0x25, 0x26,
  0x28, 0x29, 0x2b, 0x2d, 0x2e, 0x30, 0x32, 0x35, 0x37, 0x3a, 0x3c, 0x3f,
];

/** AMUSIC (.amd) and XMS-Tracker (.xms), amd.cpp. The packed kind stores empty rows as a count, and patterns can share a track. */
function amdFile(d: Uint8Array): CmodFile | null {
  const id = text(d, 1062, 9);
  if (d.length < AMD_DATA || (id !== '<o\xefQU\xeeRoR' && id !== 'MaDoKaN96')) return null;
  const label = id === 'MaDoKaN96' ? 'XMS-Tracker' : 'AMUSIC';
  const patterns = d[AMD_ORDER - 1] + 1, unpacked = d[AMD_DATA - 1] === 0x10;
  const place = new Int32Array(AMD_TRACKS * 64).fill(-1);
  /** The count byte an empty row lies under, and the first row it counts. */
  const run = new Int32Array(AMD_TRACKS * 64).fill(-1), runStart = new Uint8Array(AMD_TRACKS * 64);
  if (!unpacked) {
    let o = AMD_DATA + patterns * 18;
    const count = word(d, o);
    o += 2;
    for (let k = 0; k < count && o + 2 <= d.length; k++) {
      const t = Math.min(word(d, o), AMD_TRACKS - 1) * 64;
      o += 2;
      for (let row = 0; row < 64 && o < d.length;) {
        if (d[o] & 0x80) {
          const first = row;
          for (const end = Math.min(64, row + (d[o] & 0x7f)); row < end; row++) { place[t + row] = -1; run[t + row] = o; runStart[t + row] = first; }
          o++;
        } else { place[t + row] = o; run[t + row] = -1; o += 3; row++; }
      }
    }
  }
  const effect = (command: number, value: number): [number, number] => {
    let cmd = AMD_COMMANDS[command] ?? 0, high = Math.floor(value / 10), low = value % 10;
    if (cmd === 14) {
      if (high === 2) { cmd = 10; high = low; low = 0; }
      // As the player does it: 23 becomes 3 above, and then loses it here.
      if (high === 3) { cmd = 10; high = 0; }
    }
    if (cmd === 17) { const v = AMD_VOLUMES[value] ?? 63; high = Math.floor(v / 10); low = v % 10; }
    return [cmd, high << 4 | low];
  };
  return {
    formatId: 'amusic', label, patterns, rows: 64, voices: 9, instruments: 26, cellBytes: 3,
    track: (p, v) => {
      if (unpacked) return p * 9 + v;
      const t = word(d, AMD_DATA + (p * 9 + v) * 2);
      return t < AMD_TRACKS ? t : -1;
    },
    at: (t, row) => (unpacked ? AMD_DATA + (Math.floor(t / 9) * 64 * 9 + row * 9 + t % 9) * 3 : place[t * 64 + row]),
    decode: (b) => {
      const [cmd, param] = effect(b[1] & 15, b[0] & 0x7f);
      return { note: b[2] >> 4 ? (b[2] >> 1 & 7) * 12 + (b[2] >> 4) : 0, inst: b[1] >> 4 | (b[2] & 1) << 4, cmd, param };
    },
    commands: SIXTEEN, params: 128, effect,
    encode: (b, c) => {
      if (c.note === PLAYER_NOTE_OFF) return NO_NOTE_OFF(label);
      const [cmd, value] = c.effect === undefined ? [b[1] & 15, b[0]] : c.effect ?? [0, 0];
      const inst = c.inst ?? (b[1] >> 4 | (b[2] & 1) << 4), [octave, tone] = c.note ? digits(c.note) : [0, 0];
      return [value, (inst & 15) << 4 | cmd, (c.note === undefined ? b[2] & 0xfe : tone << 4 | octave << 1) | inst >> 4];
    },
    insert: (p, row, v, cell) => {
      const t = word(d, AMD_DATA + (p * 9 + v) * 2) * 64 + row, at = run[t] ?? -1;
      if (at < 0) return 'the file ends before this row';
      const first = runStart[t], after = Math.min(64, first + (d[at] & 0x7f)) - row - 1;
      return splice(d, at, 1, [...row > first ? [0x80 | row - first] : [], ...cell, ...after ? [0x80 | after] : []]);
    },
  };
}

const SA_COMMANDS = [0, 1, 2, 3, 4, 5, 6, 255, 8, 255, 10, 11, 12, 13, 255, 15];

/** Surprise! Adlib Tracker (.sat) and Surprise! Adlib Tracker 2 (.sa2), sa2.cpp. */
function saFile(d: Uint8Array): CmodFile | null {
  const version = d[4];
  if (text(d, 0, 4) !== 'SAdT' || version < 1 || version > 9) return null;
  const label = 'Surprise! Adlib Tracker';
  let o = 5 + 31 * (version >= 4 ? 15 : 11) + 29 * 17 + 3 + 128 + (version === 1 ? 127 : 0);
  const patterns = word(d, o);
  o += 6 + (version >= 5 ? 512 : 0);
  const orders = o;
  if (version >= 8) o += 64 * 9 + (version === 9 ? 2 : 0);
  const data = o, old = version <= 6, cellBytes = old ? 5 : 3, transpose = version <= 2 ? 0x18 : version <= 5 ? 0x0c : 0;
  // Before version 8 the player's track number is one too low (sa2.cpp: "i * 9 + j; // + 1 ???"), so a voice plays the column before.
  const track = (p: number, v: number): number => Math.min(version >= 8 ? d[orders + p * 9 + v] : p * 9 + v, 576) - 1;
  const effect = (command: number, param: number): [number, number] => [SA_COMMANDS[command], param];
  return {
    formatId: 'surpriseAdlib', label, patterns, rows: 64, voices: 9, instruments: 31, cellBytes, track,
    at: (t, row) => data + (version >= 8 ? t * 64 + row : (Math.floor(t / 9) * 64 + row) * 9 + t % 9) * cellBytes,
    decode: old
      ? (b) => ({ note: b[0] ? b[0] + transpose & 0xff : 0, inst: b[1], cmd: SA_COMMANDS[b[2] & 15], param: (b[3] << 4 | b[4]) & 0xff })
      : (b) => saPacked.decode(b, effect),
    commands: SIXTEEN, params: 256, effect,
    encode: old
      ? (b, c) => {
        if (c.note && c.note <= transpose) return `the lowest note of this version of ${label} is C-${transpose / 12}`;
        const [cmd, high, low] = c.effect === undefined ? b.subarray(2) : c.effect ? [c.effect[0], c.effect[1] >> 4, c.effect[1] & 15] : [0, 0, 0];
        return [c.note === undefined ? b[0] : c.note && c.note - transpose, c.inst ?? b[1], cmd, high, low];
      }
      : saPacked.encode,
    // A voice without a track gets one of its own behind the last.
    insert: version < 8 ? undefined : (p, row, v, cell) => {
      const track = (d.length - data) / (64 * 3);
      if (!Number.isInteger(track) || track >= 255) return 'the file has no room for another track';
      if (d[orders + p * 9 + v]) return 'the file ends before this row';
      const out = splice(d, d.length, 0, new Uint8Array(64 * 3));
      out[orders + p * 9 + v] = track + 1;
      out.set(cell, d.length + row * 3);
      return out;
    },
  };
}

/** Master Tracker (.mtr), mtr.cpp. */
function mtrFile(d: Uint8Array): CmodFile | null {
  const first = text(d, 0, 6) === 'MTRAC ', head = text(d, 0, 50);
  if (!first && !head.startsWith('MTRACK NC')) return null;
  const hex = [...head.slice(first ? 26 : 10).matchAll(/\s*([0-9a-f]{1,2})/gi)].slice(0, 5).map((m) => parseInt(m[1], 16));
  const label = 'Master Tracker', voices = hex[0] + 1, patterns = hex[first ? 1 : 2] + 1, instruments = first ? 64 : hex[4];
  const data = (first ? 53 : 70) + 256 + instruments * 64;
  const effect = (command: number, param: number): [number, number] => {
    switch (command) {
      case 0: case 1: case 2: return [command, param];
      case 3: return [0x17, param];
      case 4: return [0x18, param];
      case 5: return [0x0c, 63 - (param << 24 >> 24) & 0xff];
      case 11: return [0x0f, param];
      default: return command === 15 && param === 1 ? [0x0d, 0] : [0, 0];
    }
  };
  const isNoteOff = (b: Uint8Array): boolean => (b[2] & 15) === 15 && b[3] === 2;
  return {
    formatId: 'masterTracker', label, patterns, rows: 64, voices, instruments: Math.min(63, instruments), cellBytes: 4,
    track: (p, v) => p * voices + v,
    at: (t, row) => data + ((Math.floor(t / voices) * 64 + row) * voices + t % voices) * 4,
    decode: (b) => {
      if (isNoteOff(b)) return { ...EMPTY, note: PLAYER_NOTE_OFF };
      const [cmd, param] = effect(b[2] & 15, b[3]), signed = b[0] << 24 >> 24;
      return { note: b[0] ? (signed & 15) + (signed >> 4) * 12 & 0xff : 0, inst: b[1] & 0x3f, cmd, param };
    },
    commands: [0, 1, 2, 3, 4, 5, 11, 15], params: 256, effect,
    encode: (b, c) => {
      if (c.note === PLAYER_NOTE_OFF) return c.effect || (c.inst ?? b[1] & 0x3f) ? `a note off of ${label} takes the place of the instrument and the effect` : [0, b[1] & 0xc0, b[2] | 15, 2];
      const [cmd, param] = c.effect !== undefined ? c.effect ?? [0, 0] : isNoteOff(b) ? [0, 0] : [b[2] & 15, b[3]];
      const [octave, tone] = c.note ? digits(c.note) : [0, 0];
      return [c.note === undefined ? b[0] : octave << 4 | tone, b[1] & 0xc0 | (c.inst ?? b[1] & 0x3f), b[2] & 0xf0 | cmd, param];
    },
  };
}

/** Mlat Adlib Tracker (.mad), mad.cpp: one byte a cell, a note, a key off or a pattern break. */
function madFile(d: Uint8Array): CmodFile | null {
  if (text(d, 0, 4) !== 'MAD+') return null;
  const label = 'Mlat Adlib Tracker', BYTE: Record<number, number> = { 8: 0xff, 13: 0xfe };
  return {
    formatId: 'mlatAdlib', label, patterns: d[186], rows: 32, voices: 9, instruments: 0, cellBytes: 1,
    track: (p, v) => p * 9 + v,
    at: (t, row) => 188 + (Math.floor(t / 9) * 32 + row) * 9 + t % 9,
    decode: ([b]) => ({ ...EMPTY, note: b < 0x61 ? b : 0, cmd: b === 0xff ? 8 : b === 0xfe ? 13 : 0 }),
    commands: [8, 13], params: 1, effect: (command) => [command, 0],
    encode: ([b], c) => {
      if (c.note === PLAYER_NOTE_OFF) return `${label} ends a note with its key off effect`;
      const note = c.note ?? (b < 0x61 ? b : 0), effect = c.effect === undefined ? (b >= 0xfe ? b : 0) : c.effect ? BYTE[c.effect[0]] : 0;
      if (note && effect) return `${label} stores a note or an effect in a row, not both`;
      // A byte the player ignores stays until the cell gets something else.
      return [note || effect || (b >= 0x61 && b < 0xfe ? b : 0)];
    },
  };
}

const DFM_COMMANDS = [255, 255, 17, 19, 23, 24, 255, 13];

/** Digital-FM (.dfm), dfm.cpp: a note byte, and a second byte for an instrument or an effect when bit 7 is set. */
function dfmFile(d: Uint8Array): CmodFile | null {
  if (text(d, 0, 4) !== 'DFM\x1a') return null;
  const label = 'Digital-FM', patterns = d[904], place = new Int32Array(patterns * 9 * 64).fill(-1);
  let o = 905;
  for (let i = 0; i < patterns && o < d.length; i++) {
    const n = d[o++];
    for (let row = 0; row < 64; row++) for (let v = 0; v < 9 && o < d.length; v++) { place[(n * 9 + v) * 64 + row] = o; o += d[o] & 0x80 ? 2 : 1; }
  }
  const effect = (command: number, value: number): [number, number] => {
    const cmd = DFM_COMMANDS[command];
    return [cmd, cmd === 17 ? 63 - value * 2 & 0xff : value];
  };
  return {
    formatId: 'digitalFm', label, patterns, rows: 64, voices: 9, instruments: 32, cellBytes: 1,
    track: (p, v) => p * 9 + v,
    at: (t, row) => place[t * 64 + row] ?? -1,
    size: (at) => (d[at] & 0x80 ? 2 : 1),
    decode: (b) => {
      const note = (b[0] & 15) === 15 ? PLAYER_NOTE_OFF : (b[0] >> 4 & 7) * 12 + (b[0] & 15);
      if (!(b[0] & 0x80)) return { ...EMPTY, note };
      if (b[1] >> 5 === 1) return { ...EMPTY, note, inst: (b[1] & 31) + 1 };
      const [cmd, param] = effect(b[1] >> 5, b[1] & 31);
      return { note, inst: 0, cmd, param };
    },
    commands: [0, 2, 3, 4, 5, 6, 7], params: 32, effect,
    encode: (b, c) => {
      const second = b[0] & 0x80 ? b[1] : -1, isInst = second >> 5 === 1;
      const inst = c.inst ?? (isInst ? (second & 31) + 1 : 0), fx = c.effect === undefined ? (isInst ? -1 : second) : c.effect ? c.effect[0] << 5 | c.effect[1] : -1;
      if (inst && fx >= 0) return `${label} stores an instrument or an effect in a row, not both`;
      const [octave, tone] = c.note ? digits(c.note) : [0, 0];
      const note = c.note === undefined ? b[0] & 0x7f : c.note === PLAYER_NOTE_OFF ? 15 : octave << 4 | tone;
      return inst ? [note | 0x80, 0x20 | inst - 1] : fx >= 0 ? [note | 0x80, fx] : [note];
    },
  };
}

/**
 * LOUDNESS Sound System (.lds), lds.cpp. A position names a word stream and a transpose for each voice, and voices and
 * positions can share a stream. A row is one word: 0x80nn is nn + 1 empty rows, a lower high byte is a note (MIDI number) with
 * its instrument, a higher one a command with its value.
 */
function ldsFile(d: Uint8Array): CmodFile | null {
  const label = 'LOUDNESS', rows = d[4], patches = word(d, 15), list = 17 + patches * 46 + 2;
  const patterns = word(d, list - 2), data = list + patterns * 27 + 2;
  if (d.length < 17 || !rows || !patterns || data > d.length) return null;
  const pointer = (p: number, v: number): number => list + (p * 9 + v) * 3;
  // The loader halves the pointer, so its lowest bit is never read.
  const streams = new Map<number, { place: Int32Array; wait: Int32Array; first: Uint8Array }>(), owner = new Map<number, number>();
  for (let p = 0; p < patterns; p++) for (let v = 0; v < 9; v++) {
    const start = word(d, pointer(p, v)) >> 1;
    if (streams.has(start)) continue;
    const s = { place: new Int32Array(rows).fill(-1), wait: new Int32Array(rows).fill(-1), first: new Uint8Array(rows) };
    streams.set(start, s);
    for (let row = 0, at = data + start * 2; row < rows && at + 2 <= d.length; at += 2) {
      // Two streams over the same words: an edit of one would change the other at another row.
      if (owner.has(at)) return null;
      owner.set(at, start);
      if (d[at + 1] === 0x80 && d[at]) {
        const first = row;
        for (const end = Math.min(rows, row + d[at] + 1); row < end; row++) { s.wait[row] = at; s.first[row] = first; }
      } else s.place[row++] = at;
    }
  }
  const isNote = (b: Uint8Array): boolean => b[1] < 0x80 && !!(b[0] || b[1]);
  return {
    formatId: 'loudness', label, patterns, rows, voices: 9, instruments: Math.min(64, patches), cellBytes: 2,
    track: (p, v) => word(d, pointer(p, v)) >> 1,
    at: (t, row) => streams.get(t)?.place[row] ?? -1,
    decode: (b) => {
      if (isNote(b)) return { ...EMPTY, note: Math.max(1, b[1] - 11), inst: (b[0] & 63) + 1 };
      if (b[1] === 0xfb) return { ...EMPTY, note: PLAYER_NOTE_OFF };
      return b[1] > 0x80 ? { ...EMPTY, cmd: b[1], param: b[0] } : EMPTY;
    },
    commands: Array.from({ length: 127 }, (_, i) => 0xff - i).filter((c) => c !== 0xfb), params: 256,
    effect: (command, param) => [command, param],
    encode: (b, c) => {
      const command = b[1] > 0x80 && b[1] !== 0xfb, effect = c.effect === undefined ? (command ? [b[1], b[0]] : null) : c.effect;
      const note = c.note ?? (isNote(b) ? Math.max(1, b[1] - 11) : b[1] === 0xfb ? PLAYER_NOTE_OFF : 0), inst = c.inst ?? (isNote(b) ? (b[0] & 63) + 1 : 0);
      if (effect && (note || inst)) return `${label} stores a note or an effect in a row, not both`;
      if (effect) return [effect[1], effect[0]];
      if (note === PLAYER_NOTE_OFF) return inst ? `a note off of ${label} takes the place of the instrument` : [b[1] === 0xfb ? b[0] : 0, 0xfb];
      if (!note) return inst ? `${label} stores an instrument only with a note` : [0, 0x80];
      if (!inst) return `${label} stores every note with an instrument`;
      return [(isNote(b) ? b[0] & 0xc0 : 0) | inst - 1, c.note === undefined ? b[1] : note + 11];
    },
    insert: (p, row, v, cell) => {
      const s = streams.get(word(d, pointer(p, v)) >> 1)!, at = s.wait[row];
      if (at < 0) return 'the file ends before this row';
      const before = row - s.first[row], after = d[at] - before;
      const put = [...before ? [before - 1, 0x80] : [], ...cell, ...after ? [after - 1, 0x80] : []], out = splice(d, at, 2, put);
      for (let i = 0; i < patterns * 9; i++) {
        const o = list + i * 3, start = word(d, o);
        if (data + start <= at) continue;
        const moved = start + put.length - 2;
        if (moved > 0xffff) return `the file has no room for another row; ${label} reaches 64 KB of tracks`;
        out[o] = moved & 255;
        out[o + 1] = moved >> 8;
      }
      return out;
    },
    transpose: (p, v) => {
      const t = d[pointer(p, v) + 2], steps = (t & 127) << 25 >> 25;
      return t & 0x80 ? { note: 0, inst: steps } : { note: steps, inst: 0 };
    },
  };
}

/** Beni Tracker (.pis), pis.cpp: 64 rows of three bytes a pattern, and an order list that gives each voice its own pattern. */
function pisFile(d: Uint8Array): CmodFile | null {
  const label = 'Beni Tracker', [patterns, stored, instruments] = d, order = 3 + stored + instruments, data = order + patterns * 9;
  if (!patterns || !stored || d.length < data + stored * 192) return null;
  // The number of each stored pattern; the last one stored under a number stays.
  const place = new Map(Array.from(d.subarray(3, 3 + stored), (n, i): [number, number] => [n, data + i * 192]));
  const effect = (command: number, param: number): [number, number] => [command, param];
  return {
    formatId: 'beniTracker', label, patterns, rows: 64, voices: 9, instruments: Math.min(31, Math.max(0, ...d.subarray(3 + stored, order))), cellBytes: 3,
    track: (p, v) => (place.has(d[order + p * 9 + v]) ? d[order + p * 9 + v] : -1),
    at: (t, row) => place.get(t)! + row * 3,
    decode: (b) => ({ note: b[0] >> 4 < 12 ? (b[0] >> 1 & 7) * 12 + (b[0] >> 4) + 1 : 0, inst: (b[0] & 1) << 4 | b[1] >> 4, cmd: b[1] & 15, param: b[2] }),
    commands: SIXTEEN, params: 256, effect,
    encode: (b, c) => {
      if (c.note === PLAYER_NOTE_OFF) return NO_NOTE_OFF(label);
      const [octave, tone] = c.note ? digits(c.note) : [0, 13], [, second, param] = saPacked.encode(b, { inst: c.inst, effect: c.effect });
      return [(c.note === undefined ? b[0] & 0xfe : (tone - 1) << 4 | octave << 1) | (c.inst ?? ((b[0] & 1) << 4)) >> 4, second, param];
    },
  };
}

const LOADERS = [amdFile, saFile, mtrFile, madFile, dfmFile];
/** Files without a signature: the player's own type name picks the loader. */
const UNSIGNED = { loudness: ldsFile, beniTracker: pisFile };

/** How the importer shows the player's note and command numbers. */
export interface CmodShown { note: (note: number) => number; effect: (command: number, param: number) => [number, number] }

const slot = (cell: TrackerCell): string => `${cell.effTyp ?? 0}:${cell.eff ?? 0}`;
const isBlank = (cell: TrackerCell): boolean => !cell.note && !cell.instrument && !cell.volume && !joEffectsOf(cell).length;

function layoutOf(file: CmodFile, data: Uint8Array, load: (d: Uint8Array) => CmodFile | null, shown: CmodShown, info: AdPlugLayoutInfo): UADEPatternLayout {
  const { label } = file, zero = new Uint8Array(file.cellBytes);
  const inside = (p: number, r: number, v: number): boolean => p >= 0 && p < file.patterns && r < file.rows && v < file.voices;
  const at = (p: number, r: number, v: number): number => {
    const track = inside(p, r, v) ? file.track(p, v) : -1, o = track < 0 ? -1 : file.at(track, r);
    return o >= 0 && o + (o < data.length ? file.size?.(o) ?? file.cellBytes : file.cellBytes) <= data.length ? o : -1;
  };
  let effects: Map<string, [number, number]> | undefined;
  const effectOf = (key: string): [number, number] | undefined => {
    if (!effects) {
      effects = new Map();
      for (const c of file.commands) for (let v = 0; v < file.params; v++) {
        const k = shown.effect(...file.effect(c, v)).join(':');
        if (!effects.has(k)) effects.set(k, [c, v]);
      }
    }
    return effects.get(key);
  };

  /** The bytes of a cell with the typed content, or why the format cannot hold it. */
  const bytesFor = (stored: Uint8Array, cell: TrackerCell): number[] | string => {
    const was = file.decode(stored), change: Change = {};
    if (cell.volume) return `${label} has no volume column`;
    if (joEffectsOf({ ...cell, effTyp: 0, eff: 0 }).length) return `${label} stores one effect in a row`;
    if (cell.note !== shown.note(was.note)) {
      if (cell.note < 0) return `the lowest note of ${label} is C-0`;
      if (cell.note > NOTE_OFF_VALUE) return `${label} has no such way to end a note`;
      change.note = cell.note === NOTE_OFF_VALUE ? PLAYER_NOTE_OFF : Math.min(cell.note, NOTE_HIGHEST);
    }
    const instrument = cell.instrument ?? 0;
    if (instrument !== was.inst) {
      if (instrument && !file.instruments) return `${label} sets no instrument in a pattern; every voice has its own`;
      if (instrument > file.instruments) return `${label} has ${file.instruments} instruments`;
      change.inst = instrument;
    }
    if (slot(cell) !== shown.effect(was.cmd, was.param).join(':')) {
      change.effect = slot(cell) === '0:0' ? null : effectOf(slot(cell));
      if (change.effect === undefined) return `${label} cannot store this effect with this value`;
    }
    const bytes = file.encode(stored, change);
    if (typeof bytes === 'string') return bytes;
    const now = file.decode(Uint8Array.from(bytes));
    const kept = change.inst === undefined || now.inst === change.inst;
    return shown.note(now.note) === cell.note && kept && shown.effect(now.cmd, now.param).join(':') === slot(cell) ? bytes : `${label} cannot store this row`;
  };

  /** The place of a cell and its new bytes; the bytes come from `module`, which may already hold other edits in place. */
  const edit = (module: Uint8Array, p: number, r: number, v: number, cell: TrackerCell): { at: number; size: number; bytes: number[] } | string => {
    if (!inside(p, r, v)) {
      if (isBlank(cell)) return { at: -1, size: 0, bytes: [] };
      return p >= file.patterns ? `this song has ${file.patterns} patterns; ${label} patterns cannot be added here` : r >= file.rows ? `a pattern of ${label} has ${file.rows} rows` : `this song has ${file.voices} voices`;
    }
    const o = at(p, r, v), size = o < 0 ? 0 : file.size?.(o) ?? file.cellBytes;
    if (o < 0 && file.track(p, v) >= 0 && file.at(file.track(p, v), r) >= 0) return 'the file ends before this row';
    if (o < 0 && isBlank(cell)) return { at: -1, size: 0, bytes: [] };
    if (o < 0 && !file.insert) return 'the player reads no track for this voice here';
    const bytes = bytesFor(o < 0 ? zero : module.subarray(o, o + size), cell);
    return typeof bytes === 'string' ? bytes : { at: o, size, bytes };
  };

  // Voices that play one stored track: an edit of one shows on all of them.
  const players = new Map<number, Array<{ pattern: number; channel: number }>>();
  for (let pattern = 0; pattern < file.patterns; pattern++) for (let channel = 0; channel < file.voices; channel++) {
    const track = file.track(pattern, channel);
    if (track >= 0) players.set(track, [...players.get(track) ?? [], { pattern, channel }]);
  }

  const layout: UADEPatternLayout = {
    formatId: file.formatId,
    patternDataFileOffset: 0,
    bytesPerCell: file.cellBytes,
    rowsPerPattern: file.rows,
    numChannels: file.voices,
    numPatterns: file.patterns,
    moduleSize: data.length,
    // effectPatches and growCell always answer for the whole cell (noteUnchanged), so no writer comes here.
    encodeCell: () => { throw new Error(`${label} cells are written through effectPatches`); },
    getCellFileOffset: at,
    effectPatches: (p, r, v, cell) => {
      const e = edit(data, p, r, v, cell);
      if (typeof e === 'string') return { patches: [], refusal: e, noteUnchanged: true };
      const grown = e.at < 0 && e.bytes.length ? file.insert!(p, r, v, e.bytes) : null;
      if (typeof grown === 'string') return { patches: [], refusal: grown, noteUnchanged: true };
      return { patches: e.at >= 0 && e.bytes.length === e.size ? e.bytes.map((b, i): [number, number] => [e.at + i, b]) : [], refusal: null, noteUnchanged: true };
    },
    playTranspose: (p, r, v) => (inside(p, r, v) && file.transpose?.(p, v).note) || 0,
    ...(file.transpose && { playInstrumentTranspose: (p: number, r: number, v: number) => (inside(p, r, v) ? file.transpose!(p, v).inst : 0) }),
    ...(!file.instruments && { instrumentRows: true as const }),
  };
  if ([...players.values()].some((p) => p.length > 1)) {
    layout.propagateSharedCells = true;
    layout.sharedCells = (pattern, row, channel, was, cell) => {
      const values: Partial<TrackerCell> = {};
      for (const k of ['note', 'instrument', 'volume', 'effTyp', 'eff', 'effTyp2', 'eff2'] as const) if ((cell[k] ?? 0) !== (was[k] ?? 0)) values[k] = cell[k] ?? 0;
      if (!Object.keys(values).length || !inside(pattern, row, channel)) return [];
      return (players.get(file.track(pattern, channel)) ?? []).filter((c) => c.pattern !== pattern || c.channel !== channel).map((c) => ({ ...c, row, values }));
    };
  }
  if (file.insert || file.size) {
    layout.growCell = (module, p, r, v, cell) => {
      // `module` can hold in-place edits this layout was not made from; its offsets are the same.
      const now = module === data ? file : load(module) ?? file, e = edit(module, p, r, v, cell);
      if (typeof e === 'string') return e;
      if (!e.bytes.length) return module;
      if (e.at < 0) return now.insert!(p, r, v, e.bytes);
      return e.bytes.length === e.size && e.bytes.every((b, i) => module[e.at + i] === b) ? module : splice(module, e.at, e.size, e.bytes);
    };
    layout.relayout = (module) => {
      const next = load(module);
      return next ? layoutOf(next, module, load, shown, info) : undefined;
    };
  }
  adplugLayoutInfo.set(layout, info);
  return layout;
}

/** The layout of a module AdPlug's shared player loaded, or undefined: no reader for the format here, or one that does not agree with the player. */
export function cmodLayout(data: Uint8Array, patterns: readonly Pattern[], shown: CmodShown, positions: readonly number[], unsigned?: keyof typeof UNSIGNED): UADEPatternLayout | undefined {
  for (const loader of unsigned ? [UNSIGNED[unsigned]] : LOADERS) {
    const file = loader(data);
    if (!file) continue;
    const layout = layoutOf(file, data, loader, shown, { label: file.label, positions: [...positions] });
    if (patterns.length !== file.patterns) { console.warn(`[AdPlug] ${file.label}: ${file.patterns} stored patterns, the player has ${patterns.length}; edits are not written`); return undefined; }
    for (const [p, pattern] of patterns.entries()) for (const [v, channel] of pattern.channels.entries()) for (const [r, cell] of channel.rows.entries()) {
      const track = file.track(p, v), o = track < 0 ? -1 : file.at(track, r), size = o < 0 ? 0 : file.size?.(o) ?? file.cellBytes;
      // Behind the end of a cut-off file the loader reads zeros.
      const held = o < 0 ? EMPTY : file.decode(Uint8Array.from({ length: size }, (_, i) => data[o + i] ?? 0));
      if (shown.note(held.note) === cell.note && held.inst === (cell.instrument ?? 0) && shown.effect(held.cmd, held.param).join(':') === slot(cell)) continue;
      console.warn(`[AdPlug] ${file.label}: pattern ${p}, row ${r}, voice ${v + 1} is not what the player holds; edits are not written`);
      return undefined;
    }
    return layout;
  }
  return undefined;
}
