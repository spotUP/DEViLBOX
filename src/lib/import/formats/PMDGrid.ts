/**
 * PMDGrid.ts - the grid of a PC-98 PMD song (.m / .m2 / .mz), read the way the driver reads it.
 *
 * Every byte length, jump and state change below is the one of the driver this app plays PMD with
 * (wasm/chip-players/pmdmini-wasm/src/pmdwin/pmdwin.cpp): mmain and its part workers fmmain, psgmain, rhythmmain,
 * adpcmmain and ppz8main, their command tables commands, commandsp, commandsr, commandsm and commandsz, and oshift.
 * pmdTickExact.test.ts compares the part state of this reading with the part state of that driver in every tick.
 *
 * A song has no patterns: each part is one stream of notes with their own length in clocks. A row is the longest time
 * that hits every event, and 64 rows are one grid pattern. A cell shows the note byte of the stream; the shift commands
 * of the part are its playTranspose (docs/FORMAT_TYPED_NOTE_GRID.md). A rest is a note-off cell.
 */
import type { Pattern, TrackerCell } from '@/types';
import {
  cellFieldsEqual, registerVariableEncoder, type UADEVariablePatternLayout, type VariableLengthEncoder,
} from '@/engine/uade/UADEPatternEncoder';
import { encodeRobHubbardPattern } from '@/engine/uade/encoders/RobHubbardEncoder';
import { NOTE_OFF_VALUE, noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';
import { bpmForRowMs, tempoForRowMs } from '../rowTempo';
import { carrierRows, emptyCell, gcd } from './SeanConnollyGrid';

export const PMD_ROWS_PER_PATTERN = 64;
const MAX_TICKS = 200000;
/** Commands a part may read before a note: a loop without a note in it hangs the driver. */
const COMMAND_LIMIT = 20000;
/** The song area of the driver; what the file does not fill is 0x80 (end of part). */
const SONG_AREA = 0x10000;
/** One timer B step of the YM2608 at 7987200 Hz, in milliseconds. */
const TIMER_B_STEP_MS = 2304 / 7987.2;
/** The grid note of a drum: a drum has no pitch. */
export const PMD_DRUM_NOTE = 49;

export type PmdPartKind = 'fm' | 'ssg' | 'adpcm' | 'rhythm' | 'ppz';

/** The part table of the driver (MusPart[0..23]); 14 and 15 are its dummy and its sound effect part. */
export const PMD_PARTS: ReadonlyArray<{ index: number; kind: PmdPartKind; name: string }> = [
  ...[1, 2, 3, 4, 5, 6].map((n) => ({ index: n - 1, kind: 'fm' as const, name: `FM ${n}` })),
  ...[1, 2, 3].map((n) => ({ index: n + 10, kind: 'fm' as const, name: `FM 3 Extra ${n}` })),
  ...[1, 2, 3].map((n) => ({ index: n + 5, kind: 'ssg' as const, name: `SSG ${n}` })),
  { index: 9, kind: 'adpcm', name: 'ADPCM' },
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ index: n + 15, kind: 'ppz' as const, name: `PPZ8 ${n}` })),
  { index: 10, kind: 'rhythm', name: 'Rhythm' },
];
/** The order the driver runs them in within one tick. */
const RUN_ORDER = [6, 7, 8, 3, 4, 5, 0, 1, 2, 11, 12, 13, 10, 9, 16, 17, 18, 19, 20, 21, 22, 23];
const KIND = new Map(PMD_PARTS.map((p) => [p.index, p.kind]));

/** Bits of a rhythm part's drum word. */
export const PMD_DRUMS = [
  'Bass Drum', 'Snare Drum 1', 'Tom Low', 'Tom Middle', 'Tom High', 'Rim Shot', 'Snare Drum 2',
  'Closed Hi-Hat', 'Open Hi-Hat', 'Crash Cymbal', 'Ride Cymbal',
] as const;
/** Bits of command EB: the rhythm voices of the YM2608. */
export const PMD_CHIP_DRUMS = ['Bass Drum', 'Snare Drum', 'Top Cymbal', 'Hi-Hat', 'Tom-Tom', 'Rim Shot'] as const;

export interface PmdPart {
  /** Offset of the next byte in the song area, or -1 for a part the song does not play. */
  address: number;
  length: number;
  gate: number;
  /** The key played (octave << 4 | semitone), 255 for none. */
  key: number;
  volume: number;
  nextVolume: number;
  shift: number;
  shiftDefault: number;
  voice: number;
  /** Driver mask bits: 0x40 muted by command C0, 0x20 no FM operator assigned. */
  mask: number;
  slots: number;
  loop: number;
  loopCheck: number;
  gateA: number;
  gateB: number;
  gateMinimum: number;
  gateRandom: number;
  events: number;
}

export interface PmdEvent {
  part: number;
  tick: number;
  /** Offset of the note byte in the song area; for a rhythm part the first byte of the drum word. */
  at: number;
  kind: 'note' | 'rest' | 'drums' | 'chipDrums' | 'masked';
  /** The note byte as stored; for drums the drum word. */
  byte: number;
  /** The typed key before the shift (octave * 12 + semitone), null when the driver's table has no such key. */
  key: number | null;
  transpose: number;
  voice: number;
  volume: number;
  /** Semitones of a portamento note (command DA), 0 for none. */
  slide: number;
  /** The byte repeats the key before it (0x0C). */
  repeats: boolean;
}

const signed = (v: number): number => (v << 24) >> 24;
/** The length of each command's arguments where the command changes nothing the grid shows. */
const ARGUMENTS: Record<number, number> = {
  0xfa: 2, 0xf2: 4, 0xf1: 1, 0xf0: 4, 0xef: 2, 0xee: 1, 0xed: 1, 0xec: 1, 0xea: 1, 0xe9: 1, 0xe8: 1, 0xe6: 1, 0xe5: 2, 0xe4: 1,
  0xe1: 1, 0xe0: 1, 0xdf: 1, 0xdc: 1, 0xdb: 1, 0xda: 1, 0xd9: 1, 0xd8: 1, 0xd7: 1, 0xd6: 2, 0xd5: 2, 0xd4: 1, 0xd3: 1, 0xd2: 1,
  0xd1: 1, 0xd0: 1, 0xcf: 1, 0xce: 6, 0xcd: 5, 0xcc: 1, 0xcb: 1, 0xca: 1, 0xc9: 1, 0xc8: 3, 0xc7: 3, 0xc6: 6, 0xc5: 1, 0xc3: 2,
  0xc2: 1, 0xc1: 0, 0xbf: 4, 0xbe: 1, 0xbd: 2, 0xbc: 1, 0xbb: 1, 0xba: 1, 0xb9: 1, 0xb8: 2, 0xb7: 1, 0xb6: 1, 0xb5: 2, 0xb4: 16,
};

/** The part table of a file in the driver's own form, or null when it is not a PMD song. */
export function pmdHeader(file: Uint8Array): { parts: number[]; rhythmTable: number; voices: number } | null {
  // byte 0: 0 (PC-98) or a small flag for the X68000; then the song area starts with the offset of the first part.
  if (file.length < 0x1b || file[0] > 0x0f || (file[1] !== 0x18 && file[1] !== 0x1a) || file[2] !== 0) return null;
  const word = (o: number): number => file[1 + o] | (file[2 + o] << 8);
  const parts = Array.from({ length: 11 }, (_, i) => word(i * 2));
  const rhythmTable = word(22);
  if ([...parts, rhythmTable].some((o) => o < file[1] || o >= file.length)) return null;
  return { parts, rhythmTable, voices: file[1] === 0x1a ? word(24) : -1 };
}

/** The reading half of the driver: `tick` runs every part one clock and returns the events the parts read in it. */
export class PmdReader {
  readonly song = new Uint8Array(SONG_AREA).fill(0x80);
  readonly parts: PmdPart[];
  tempo = 200;
  tempoFine = 0;
  drums = 0;
  loops = 0;
  time = -1;
  /** A part read commands without end: the driver hangs here. */
  stuck = false;
  /** Per part: the tick its loop starts at and the tick it first went back. */
  readonly loopFrom = new Map<number, number>();
  readonly loopedAt = new Map<number, number>();
  private readonly infinite = new Map<number, number>();
  private readonly partLoopTick = new Map<number, number>();
  private readonly rhythmTable: number;
  private readonly pcMachine: boolean;
  private rhythmAt = -1;
  private volumePush = 0;
  private out: PmdEvent[] = [];

  constructor(file: Uint8Array) {
    const header = pmdHeader(file);
    if (!header) throw new Error('not a PMD song');
    this.song.set(file.subarray(1, SONG_AREA));
    this.rhythmTable = header.rhythmTable;
    this.pcMachine = file[0] === 0;
    this.setTempo(200);
    this.parts = Array.from({ length: 24 }, (_, i): PmdPart => {
      const kind = KIND.get(i), at = i < 11 ? header.parts[i] : -1;
      return {
        address: at >= 0 && this.song[at] !== 0x80 ? at : -1, length: 1, gate: 0, key: 255, nextVolume: 0, shift: 0, shiftDefault: 0,
        volume: kind === 'fm' ? 108 : kind === 'ssg' ? 8 : kind === 'rhythm' ? 15 : 128,
        voice: 0, mask: 0, slots: i < 6 ? 0xf0 : 0, loop: -1, loopCheck: 0, gateA: 0, gateB: 0, gateMinimum: 0, gateRandom: 0, events: 0,
      };
    });
  }

  tick(): PmdEvent[] {
    this.time++;
    this.out = [];
    let work = 3;
    for (const index of RUN_ORDER) {
      const p = this.parts[index], kind = KIND.get(index)!;
      if (p.address < 0 || (!this.pcMachine && (kind === 'ssg' || kind === 'rhythm' || kind === 'adpcm'))) continue;
      p.length--;
      if (p.length === 0) {
        if (kind === 'rhythm') this.readRhythm(p, index);
        else this.readNote(p, index, kind);
      }
      work &= p.loopCheck;
    }
    if (work) {
      for (const p of this.parts) if (p.loopCheck !== 3) p.loopCheck = 0;
      this.loops = work === 3 ? -1 : this.loops + 1;
    }
    return this.out;
  }

  private word(at: number): number { return this.song[at & 0xffff] | (this.song[(at + 1) & 0xffff] << 8); }

  private emit(e: Omit<PmdEvent, 'tick'>): void { this.out.push({ ...e, tick: this.time }); }

  private goBack(p: PmdPart, index: number, from: number): void {
    p.loopCheck = 1;
    if (!this.loopedAt.has(index)) { this.loopedAt.set(index, this.time); this.loopFrom.set(index, from); }
  }

  private readNote(p: PmdPart, index: number, kind: PmdPartKind): void {
    let at = p.address;
    for (let guard = 0; guard < COMMAND_LIMIT; guard++) {
      const code = this.song[at];
      if (code === 0x80) {
        p.address = at;
        p.loopCheck = 3;
        p.key = 255;
        if (p.loop < 0) return;
        this.goBack(p, index, this.partLoopTick.get(index) ?? 0);
        at = p.loop;
        continue;
      }
      if (code > 0x80 && code !== 0xda) { at = this.command(p, index, kind, at); continue; }

      const slides = code === 0xda, noteAt = slides ? at + 1 : at, byte = this.song[noteAt];
      const base = { part: index, at: noteAt, byte, transpose: p.shift + p.shiftDefault, voice: p.voice, slide: 0, repeats: false };
      p.length = this.song[noteAt + (slides ? 2 : 1)];
      at = noteAt + (slides ? 3 : 2);
      p.events++;
      if (p.mask) {
        p.key = 255;
        this.volumePush--;
        if (this.volumePush !== 0) p.nextVolume = 0;
        this.emit({ ...base, kind: 'masked', key: null, volume: 0 });
      } else {
        const before = p.key;
        const played = this.shifted(p, byte), repeats = byte === 0x0c;
        p.key = (played & 0x0f) === 0x0f ? 255 : kind === 'adpcm' && played >= 0x60 ? adpcmKey(played) : played;
        // the second key of a portamento is looked up while the first one is the current key
        const target = slides ? this.shifted(p, this.song[noteAt + 1]) : played;
        at = this.setGate(p, at);
        if (p.nextVolume && p.key !== 255) {
          this.volumePush--;
          if (this.volumePush !== 0) p.nextVolume = 0;
        }
        const key = repeats ? keyNumber(before) : keyNumber(byte);
        const slide = slides && (played & 0x0f) < 12 && (target & 0x0f) < 12 ? keyNumber(target)! - keyNumber(played)! : 0;
        this.emit({
          ...base, repeats, slide, key,
          transpose: repeats || p.key === 255 ? 0 : base.transpose,
          kind: p.key === 255 ? 'rest' : 'note', volume: p.nextVolume ? p.nextVolume - 1 : p.volume,
        });
      }
      this.volumePush = 0;
      p.address = at;
      return;
    }
    this.stuck = true;
    p.address = -1;
  }

  /** oshift: the key byte with the part's shift. */
  private shifted(p: PmdPart, byte: number): number {
    if (byte === 0x0f) return byte;
    if (byte === 0x0c) return p.key >= 0x80 ? 0x0f : p.key;
    const shift = p.shift + p.shiftDefault;
    if (shift === 0) return byte;
    let semitone = (byte & 0x0f) + shift, octave = byte >> 4;
    if (shift < 0) {
      while (semitone < 0) { octave--; semitone += 12; }
      return (Math.max(0, octave) << 4) | semitone;
    }
    while (semitone >= 12) { octave++; semitone -= 12; }
    return (Math.min(7, octave) << 4) | semitone;
  }

  /** calc_q without its random part. */
  private setGate(p: PmdPart, at: number): number {
    if (this.song[at] === 0xc1) { p.gate = 0; return at + 1; }
    const gate = p.gateA + (p.gateB ? (p.length * p.gateB) >> 8 : 0);
    p.gate = p.gateMinimum ? Math.max(0, Math.min(gate, p.length - p.gateMinimum)) : gate;
    return at;
  }

  private readRhythm(p: PmdPart, index: number): void {
    let at = p.address;
    for (let guard = 0; guard < COMMAND_LIMIT; guard++) {
      // the pattern first, then the part stream until it names the next pattern
      const code = this.rhythmAt < 0 ? 0xff : this.song[this.rhythmAt];
      if (code !== 0xff) {
        if ((code & 0xc0) === 0xc0) { this.rhythmAt = this.command(p, index, 'rhythm', this.rhythmAt); continue; }
        const noteAt = this.rhythmAt, wide = (code & 0x80) !== 0;
        const word = wide ? ((code << 8) | this.song[noteAt + 1]) & 0x3fff : 0;
        this.drums = p.mask ? 0 : word;
        p.length = this.song[noteAt + (wide ? 2 : 1)];
        this.rhythmAt = noteAt + (wide ? 3 : 2);
        p.events++;
        this.volumePush = 0;
        this.emit({ part: index, at: noteAt, kind: wide ? (p.mask ? 'masked' : 'drums') : 'rest', byte: word, key: null, transpose: 0, voice: 0, volume: p.volume, slide: 0, repeats: false });
        return;
      }
      this.rhythmAt = -1;
      const next = this.song[at];
      if (next < 0x80) {
        at++;
        p.address = at;
        this.rhythmAt = this.word(this.rhythmTable + next * 2);
      } else if (next > 0x80) {
        at = this.command(p, index, 'rhythm', at);
      } else {
        p.address = at;
        p.loopCheck = 3;
        if (p.loop < 0) return;
        this.goBack(p, index, this.partLoopTick.get(index) ?? 0);
        at = p.loop;
      }
    }
    this.stuck = true;
    p.address = -1;
  }

  /** One command of a part: the state it changes, and the offset behind it. */
  private command(p: PmdPart, index: number, kind: PmdPartKind, start: number): number {
    const b = this.song, code = b[start];
    let at = start + 1;
    const pcm = kind === 'adpcm' || kind === 'ppz', rhythm = kind === 'rhythm';
    switch (code) {
      case 0xff: if (kind !== 'ssg' && !rhythm) p.voice = b[at]; return at + 1;
      case 0xfe: if (!rhythm) { p.gateA = b[at]; if (!pcm) p.gateRandom = 0; } return at + 1;
      case 0xfd: p.volume = b[at]; return at + 1;
      case 0xfc: return this.tempoCommand(at);
      case 0xfb: return at;
      case 0xf9:
        b[(this.word(at) + 1) & 0xffff] = 0;
        at += 2;
        this.infinite.set(at, this.time);
        return at;
      case 0xf8: {
        const count = b[at++];
        const target = this.word(at + 1) + 2;
        if (count) {
          b[at] = (b[at] + 1) & 0xff;
          if (b[at] === count) return at + 3;
        } else this.goBack(p, index, this.infinite.get(target) ?? 0);
        return target;
      }
      case 0xf7: {
        const end = this.word(at);
        return ((b[end] - 1) & 0xffffffff) === b[end + 1] ? end + 4 : at + 2;
      }
      case 0xf6: p.loop = at; this.partLoopTick.set(index, this.time); return at;
      case 0xf5: if (!rhythm) p.shift = signed(b[at]); return at + 1;
      case 0xe7: if (!rhythm) p.shift += signed(b[at]); return at + 1;
      case 0xb2: if (!rhythm) p.shiftDefault = signed(b[at]); return at + 1;
      case 0xf4: p.volume = kind === 'fm' ? Math.min(127, p.volume + 4) : pcm ? p.volume + 16 : p.volume < 15 ? p.volume + 1 : p.volume; return at;
      case 0xf3: p.volume = Math.max(0, p.volume - (kind === 'fm' ? 4 : pcm ? 16 : 1)); return at;
      case 0xe3:
        if (kind === 'fm') p.volume = Math.min(127, p.volume + b[at]);
        else if (pcm || p.volume + b[at] < 16) p.volume += b[at];
        return at + 1;
      case 0xe2:
        if (kind === 'fm' || pcm) p.volume = Math.max(0, p.volume - b[at]);
        else if (p.volume >= b[at]) p.volume -= b[at];
        return at + 1;
      case 0xde: p.nextVolume = Math.min(kind === 'fm' ? 127 : pcm ? 254 : 15, p.volume + b[at]) + 1; this.volumePush = 1; return at + 1;
      case 0xdd: p.nextVolume = Math.min(254, Math.max(0, p.volume - b[at])) + 1; this.volumePush = 1; return at + 1;
      case 0xeb:
        this.emit({ part: index, at, kind: 'chipDrums', byte: b[at], key: null, transpose: 0, voice: 0, volume: 0, slide: 0, repeats: false });
        return at + 1;
      case 0xcf:
        if (kind === 'fm' && p.slots !== (b[at] & 0xf0)) {
          p.slots = b[at] & 0xf0;
          p.mask = p.slots ? p.mask & ~0x20 : p.mask | 0x20;
        }
        return at + 1;
      case 0xc6:
        if (kind === 'fm') for (let i = 0; i < 3; i++) this.startPart(11 + i, this.word(at + i * 2), 108);
        return at + 6;
      case 0xb4:
        if (kind === 'adpcm') for (let i = 0; i < 8; i++) this.startPart(16 + i, this.word(at + i * 2), 128);
        return at + 16;
      case 0xc4: if (!rhythm) p.gateB = b[at]; return at + 1;
      case 0xb3: if (!rhythm) p.gateMinimum = b[at]; return at + 1;
      case 0xb1: if (!rhythm) p.gateRandom = b[at]; return at + 1;
      case 0xc0:
        if (b[at] < 2) { p.mask = b[at] ? p.mask | 0x40 : p.mask & ~0x40; return at + 1; }
        if (b[at] >= 0xf5) return at + 2;
        b[at] = 0x80; // the driver ends the part at a sub command it does not have
        return at;
      default: {
        const size = ARGUMENTS[code];
        if (size !== undefined) return at + size;
        b[start] = 0x80; // the same for a command it does not have
        return start;
      }
    }
  }

  private startPart(index: number, address: number, volume: number): void {
    if (!address) return;
    const p = this.parts[index];
    Object.assign(p, { address, length: 1, key: 255, volume });
    if (index < 16) p.mask |= 0x20;
  }

  private setTempo(timer: number): void {
    this.tempo = timer;
    this.tempoFine = timer === 256 ? 255 : Math.min(255, (Math.trunc((0x112c * 2) / (256 - timer)) + 1) >> 1);
  }

  private setFineTempo(value: number): void {
    this.tempoFine = value;
    this.tempo = value >= 18 ? 256 - Math.trunc(0x112c / value) - (0x112c % value >= 128 ? 1 : 0) : 0;
  }

  private tempoCommand(at: number): number {
    const value = this.song[at];
    if (value < 251) { this.setTempo(value); return at + 1; }
    const argument = this.song[at + 1], change = signed(argument);
    if (value === 0xff) this.setFineTempo(Math.max(18, argument));
    else if (value === 0xfe) this.setTempo(Math.min(250, Math.max(0, this.tempo + change)));
    else {
      const fine = this.tempoFine + change;
      this.setFineTempo(change >= 0 ? Math.min(255, fine) : fine < 0 ? 18 : fine);
    }
    return at + 2;
  }
}

/** The key the ADPCM worker keeps above octave 6: C to E can double their rate once more, the others cannot (fnumsetm). */
function adpcmKey(key: number): number {
  return (key & 0x0f) | ((key & 0x0f) < 5 ? 0x60 : 0x50);
}

/** Semitones from key 0x00, or null for a byte outside the driver's twelve keys. */
function keyNumber(key: number): number | null {
  return key < 0x80 && (key & 0x0f) < 12 ? (key >> 4) * 12 + (key & 0x0f) : null;
}

/**
 * The pitch (1 = C-0) of key 0x00. From the frequency tables of the driver: FM key 0x40 is 261.5 Hz (fnum 0x26a, block 4),
 * SSG key 0x30 is 261.7 Hz (period 0xee9 >> 3), both C-4. A PCM part sets a sample rate: its keys are named as the FM ones.
 */
const lowestPitch = (kind: PmdPartKind): number => (kind === 'ssg' ? 13 : 1);

const VOLUME_RANGE: Record<PmdPartKind, number> = { fm: 127, ssg: 15, adpcm: 255, ppz: 255, rhythm: 15 };

export interface PmdInstrument { kind: PmdPartKind | 'chipDrum'; number: number; name: string }

/** What one grid cell stands for in the file. */
interface Placement { part: number; offset: number; kind: PmdPartKind; note: number; instrument: number; drum: number; locked: string | null }

export interface PmdGrid {
  patterns: Pattern[];
  layout: UADEVariablePatternLayout;
  instruments: PmdInstrument[];
  ticks: number;
  rowTicks: number;
  /** The tick the song goes on at after its last row. */
  loopTick: number;
  /** Every part ends: the song does not repeat. */
  stops: boolean;
  speed: number;
  bpm: number;
  /** Notes with no name in the grid (above B-7, or a byte outside the driver's keys): they have no cell. */
  unnamedNotes: number;
  /** `pattern:channel:row` to what the file stores there. */
  placed: Map<string, Placement>;
}

const pmdEncoder: VariableLengthEncoder = { formatId: 'pmd', encodePattern: (rows: TrackerCell[]) => encodeRobHubbardPattern(rows) };
registerVariableEncoder(pmdEncoder);

const lcm = (a: number, c: number): number => (a / gcd(a, c)) * c;

/** Runs the song to its end or its loop. The loop is moved to a pattern border: the rows up to there play once more. */
function readSong(file: Uint8Array): { events: PmdEvent[]; tempos: Array<{ tick: number; tempo: number }>; ticks: number; rowTicks: number; loopTick: number; stops: boolean; played: number[] } | null {
  const reader = new PmdReader(file);
  const events: PmdEvent[] = [], tempos: Array<{ tick: number; tempo: number }> = [];
  const step = (): void => {
    const tempo = reader.tempo;
    events.push(...reader.tick());
    if (reader.tempo !== tempo || reader.time === 0) tempos.push({ tick: reader.time, tempo: reader.tempo });
  };
  while (reader.loops === 0 && !reader.stuck && reader.time < MAX_TICKS) step();
  if (reader.stuck || !events.length) return null;
  const divide = (first: number): number => events.reduce((g, e) => gcd(g, e.tick), first) || 1;
  const played = PMD_PARTS.map((p) => p.index).filter((i) => reader.parts[i].events > 0);
  if (reader.loops !== 1) return { events, tempos, ticks: reader.time, rowTicks: divide(reader.time), loopTick: 0, stops: reader.loops < 0, played };

  const looped = reader.time;
  const parts = [...reader.loopedAt.keys()];
  const period = parts.map((i) => reader.loopedAt.get(i)! - reader.loopFrom.get(i)!).filter((n) => n > 0).reduce(lcm, 1);
  // from the first tick on in which every part is in its loop, or has ended, the song repeats
  const ended = reader.parts.flatMap((p, i) => (p.loopCheck === 3 && !reader.loopedAt.has(i) ? events.filter((e) => e.part === i).slice(-1).map((e) => e.tick) : []));
  const inLoop = Math.max(0, ...parts.map((i) => reader.loopFrom.get(i)!), ...ended);
  let rowTicks = gcd(divide(period), inLoop) || 1;
  for (;;) {
    const border = rowTicks * PMD_ROWS_PER_PATTERN;
    const loopTick = Math.ceil(inLoop / border) * border, end = loopTick + period;
    // shortcut: parts whose loops do not meet within MAX_TICKS are cut where every part has looped once; raise MAX_TICKS to show more
    if (end > MAX_TICKS) return { events: events.filter((e) => e.tick < looped), tempos, ticks: looped, rowTicks: gcd(rowTicks, looped), loopTick: 0, stops: false, played };
    while (reader.time < end - 1 && !reader.stuck) step();
    const all = divide(rowTicks);
    if (all === rowTicks) return { events: events.filter((e) => e.tick < end), tempos: tempos.filter((t) => t.tick < end), ticks: end, rowTicks, loopTick, stops: false, played };
    rowTicks = all;
  }
}

/** The grid and layout of a PMD song, or null when the file is not one or plays nothing. */
export function buildPmdGrid(file: Uint8Array, sourceFile = ''): PmdGrid | null {
  const header = pmdHeader(file);
  const read = header && readSong(file);
  if (!header || !read) return null;
  const R = PMD_ROWS_PER_PATTERN;
  const { events, tempos, ticks, rowTicks, loopTick, stops, played } = read;

  // Channels: every part the song plays, one per drum of the rhythm part, one per rhythm voice of the chip.
  const drumBits = events.reduce((m, e) => (e.kind === 'drums' ? m | e.byte : m), 0);
  const chipBits = events.reduce((m, e) => (e.kind === 'chipDrums' ? m | (e.byte & 0x3f) : m), 0);
  const names: string[] = [], partChannel = new Map<number, number>(), drumChannel = new Map<number, number>(), chipChannel = new Map<number, number>();
  for (const p of PMD_PARTS) if (p.kind !== 'rhythm' && played.includes(p.index)) { partChannel.set(p.index, names.length); names.push(p.name); }
  PMD_DRUMS.forEach((name, bit) => { if (drumBits & (1 << bit)) { drumChannel.set(bit, names.length); names.push(`Drum ${name}`); } });
  PMD_CHIP_DRUMS.forEach((name, bit) => { if (chipBits & (1 << bit)) { chipChannel.set(bit, names.length); names.push(`Rhythm Chip ${name}`); } });
  if (!names.length) return null;

  const used = new Map<string, PmdInstrument>();
  for (const e of events) {
    if (e.kind !== 'note') continue;
    const kind = KIND.get(e.part)!, number = kind === 'ssg' ? 0 : e.voice;
    const label = { fm: `FM Voice ${number}`, ssg: 'SSG', adpcm: `ADPCM Sample ${number}`, ppz: `PPZ8 Sample ${number}`, rhythm: '' }[kind];
    used.set(`${kind}:${number}`, { kind, number, name: label });
  }
  const order: Array<PmdInstrument['kind']> = ['fm', 'ssg', 'adpcm', 'ppz'];
  const instruments = [...used.values()].sort((a, c) => order.indexOf(a.kind) - order.indexOf(c.kind) || a.number - c.number);
  for (const bit of drumChannel.keys()) instruments.push({ kind: 'rhythm', number: bit, name: PMD_DRUMS[bit] });
  for (const bit of chipChannel.keys()) instruments.push({ kind: 'chipDrum', number: bit, name: PMD_CHIP_DRUMS[bit] });
  const idOf = new Map(instruments.map((x, i) => [`${x.kind}:${x.number}`, i + 1]));

  const { speed, bpm } = tempoForRowMs(rowTicks * (256 - tempos[0].tempo) * TIMER_B_STEP_MS);
  const rowCount = Math.ceil(ticks / rowTicks) || 1;
  const lines: TrackerCell[][] = names.map(() => []);
  const placed: PmdGrid['placed'] = new Map();
  const transposes = new Map<string, number>();
  const noteBytes: NonNullable<UADEVariablePatternLayout['noteBytes']> = [];
  let unnamedNotes = 0;
  const lastOf = new Map<number, Placement>();
  const place = (channel: number, row: number, pl: Placement, base: number): void => {
    const pattern = Math.floor(row / R), key = `${pattern}:${channel}:${row % R}`;
    placed.set(key, pl);
    noteBytes.push({ pattern, channel, row: row % R, offset: pl.offset, note: pl.note, base });
  };

  for (const e of events) {
    const row = e.tick / rowTicks, kind = KIND.get(e.part)!;
    if (e.kind === 'chipDrums') {
      chipChannel.forEach((channel, bit) => {
        if (e.byte & (1 << bit)) lines[channel][row] = { ...emptyCell(), note: e.byte & 0x80 ? NOTE_OFF_VALUE : PMD_DRUM_NOTE, instrument: e.byte & 0x80 ? 0 : idOf.get(`chipDrum:${bit}`)! };
      });
      continue;
    }
    if (e.kind === 'drums') {
      drumChannel.forEach((channel, bit) => {
        const hit = (e.byte & (1 << bit)) !== 0, instrument = idOf.get(`rhythm:${bit}`)!;
        if (hit) lines[channel][row] = { ...emptyCell(), note: PMD_DRUM_NOTE, instrument };
        place(channel, row, { part: e.part, offset: e.at + 1, kind, note: hit ? PMD_DRUM_NOTE : 0, instrument, drum: bit, locked: null }, 1000 + bit);
      });
      continue;
    }
    const channel = partChannel.get(e.part);
    if (channel === undefined || e.kind === 'masked') { lastOf.delete(e.part); continue; }
    const instrument = idOf.get(`${kind}:${kind === 'ssg' ? 0 : e.voice}`) ?? 0;
    // the repeat byte shows the key of the note before it, so neither of the two can change alone
    const before = lastOf.get(e.part);
    const locked = e.repeats ? 'the song stores a repeat of the note before it here' : null;
    if (e.repeats && before) before.locked = 'the song stores a repeat of this note behind it';
    if (e.kind === 'rest') {
      lines[channel][row] = { ...emptyCell(), note: NOTE_OFF_VALUE };
      const pl = { part: e.part, offset: e.at + 1, kind, note: NOTE_OFF_VALUE, instrument, drum: -1, locked };
      place(channel, row, pl, lowestPitch(kind));
      lastOf.set(e.part, pl);
      continue;
    }
    const pitch = e.key === null ? NaN : lowestPitch(kind) + e.key;
    const note = pitch <= 96 ? pitchToNoteValue(pitch) : 0;
    if (!note) { unnamedNotes++; lastOf.delete(e.part); continue; }
    lines[channel][row] = {
      ...emptyCell(), note, instrument, volume: 0x10 + Math.round((Math.min(e.volume, VOLUME_RANGE[kind]) * 0x40) / VOLUME_RANGE[kind]),
      ...(e.slide ? { effTyp: e.slide > 0 ? 0x01 : 0x02, eff: Math.min(255, Math.abs(e.slide)) } : {}),
    };
    const pl = { part: e.part, offset: e.at + 1, kind, note, instrument, drum: -1, locked };
    place(channel, row, pl, lowestPitch(kind) + (e.repeats ? 2000 + note : 0));
    transposes.set(`${Math.floor(row / R)}:${channel}:${row % R}`, e.transpose);
    lastOf.set(e.part, pl);
  }
  // Tempo changes, in the second effect column of the first channel.
  for (const { tick, tempo } of tempos.slice(1)) {
    const row = tick / rowTicks, cell = lines[0][row] ?? emptyCell();
    lines[0][row] = { ...cell, effTyp2: 0x0f, eff2: bpmForRowMs(rowTicks * (256 - tempo) * TIMER_B_STEP_MS, speed) };
  }

  const patterns: Pattern[] = Array.from({ length: Math.ceil(rowCount / R) }, (_, p) => {
    const length = Math.min(R, rowCount - p * R);
    return {
      id: `pattern-${p}`, name: `Pattern ${p}`, length,
      channels: lines.map((line, ch) => ({
        id: `channel-${ch}`, name: names[ch], muted: false, solo: false, collapsed: false,
        volume: 100, pan: 0, instrumentId: null, color: null,
        rows: Array.from({ length }, (_, r) => line[p * R + r] ?? emptyCell()),
      })),
      importMetadata: {
        sourceFormat: 'PMD' as const, sourceFile, importedAt: new Date().toISOString(),
        originalChannelCount: names.length, originalPatternCount: 1, originalInstrumentCount: instruments.length,
      },
    };
  });
  const start = 1 + Math.min(...header.parts, header.rhythmTable);
  const layout: UADEVariablePatternLayout = {
    formatId: 'pmd', numChannels: names.length, numFilePatterns: 1, rowsPerPattern: R, moduleSize: file.length, encoder: pmdEncoder,
    filePatternAddrs: [start], filePatternSizes: [file.length - start],
    trackMap: patterns.map(() => names.map(() => 0)),
    blockRows: [carrierRows(file, start, file.length - start)],
    propagateSharedCells: true,
    playTranspose: (pattern, row, channel) => transposes.get(`${pattern}:${channel}:${row}`) ?? 0,
    noteBytes,
  };
  return { patterns, layout, instruments, ticks, rowTicks, loopTick, stops, speed, bpm, unnamedNotes, placed };
}

/** The song's byte for a grid note, or null when a part of this kind has no such key. */
function keyByte(note: number, kind: PmdPartKind): number | null {
  if (note === NOTE_OFF_VALUE) return 0x0f;
  const key = (noteValueToPitch(note) ?? NaN) - lowestPitch(kind);
  return key >= 0 && key < 96 ? (Math.floor(key / 12) << 4) | (key % 12) : null;
}

/**
 * The song with the grid's note edits, and a warning for every edit the file has no byte for. A note, a rest and a drum
 * hit each have their byte; lengths, voices, volumes and tempo are commands between the notes and stay as they are.
 */
export function applyPmdGridEdits(source: Uint8Array, edited: readonly Pattern[]): { data: Uint8Array; patched: number; warnings: string[] } {
  const data = new Uint8Array(source);
  const base = buildPmdGrid(source);
  if (!base) return { data, patched: 0, warnings: ['the module is not a PMD song this grid can read'] };
  const warnings: string[] = [];
  const wanted = new Map<number, Set<number>>();
  const drums = new Map<string, { offset: number; bit: number; states: Set<boolean> }>();
  edited.forEach((pat, p) => pat.channels.forEach((chn, v) => chn.rows.forEach((cell, r) => {
    const refuse = (why: string): void => { warnings.push(`PMD voice ${v + 1}, pattern ${p}, row ${r}: ${why}; it is not written`); };
    const was = base.patterns[p]?.channels[v]?.rows[r] ?? emptyCell();
    if (cellFieldsEqual(cell, was)) return;
    const pl = base.placed.get(`${p}:${v}:${r}`);
    if (!pl) { refuse('the song has no note stored for this'); return; }
    const note = cell.note ?? 0;
    // a rest and a note are one byte: the voice and the volume in force come with it
    const other = {
      ...cell, note: was.note,
      instrument: note !== pl.note && [0, pl.instrument].includes(cell.instrument ?? 0) ? was.instrument : cell.instrument,
      volume: note !== pl.note && !cell.volume ? was.volume : cell.volume,
    };
    if (!cellFieldsEqual(other, was)) {
      refuse((cell.instrument ?? 0) !== was.instrument ? `only the note can change, the song plays instrument ${pl.instrument} here` : 'only the note of this cell can change');
      return;
    }
    if (note === pl.note) return;
    if (pl.locked) { refuse(pl.locked); return; }
    if (pl.drum >= 0) {
      if (note !== 0 && note !== PMD_DRUM_NOTE) { refuse('a drum has no pitch, its note is C-4'); return; }
      const key = `${pl.offset}:${pl.drum}`, entry = drums.get(key) ?? { offset: pl.offset, bit: pl.drum, states: new Set<boolean>() };
      drums.set(key, entry);
      entry.states.add(note !== 0);
      return;
    }
    if (note === 0) { refuse('a stored note can be changed or made a note off, not removed'); return; }
    const byte = keyByte(note, pl.kind);
    if (byte === null) { refuse(`note ${note} is outside the range of this part`); return; }
    wanted.set(pl.offset, (wanted.get(pl.offset) ?? new Set<number>()).add(byte));
  })));
  let patched = 0;
  for (const [offset, bytes] of wanted) {
    if (bytes.size === 1) { data[offset] = [...bytes][0]; patched++; }
    else warnings.push(`note byte ${offset}: cells that play it were edited to different values; not written`);
  }
  for (const { offset, bit, states } of drums.values()) {
    const at = offset + (bit < 8 ? 1 : 0), flag = 1 << (bit & 7);
    data[at] = states.has(true) ? data[at] | flag : data[at] & ~flag;
    patched++;
  }
  return { data, patched, warnings };
}
