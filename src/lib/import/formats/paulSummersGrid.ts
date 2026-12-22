/**
 * paulSummersGrid.ts - the Paul Summers tracker grid, read from the module's own voice command streams.
 *
 * Source of truth: third-party/nuade/players/paulsummers (ps_module.c detection and table location, paulsummers.c the
 * tick, the stream grammar and the slides). A module is the eagleplayer's engine image: InitPlayer code locates the song
 * table (20-byte entries, entry 0 is no song; four voice offsets, then tempo, tempo start, u16 timer) and the period table
 * (u32 entries counted down from its address). A voice stream (offsets are from the song table; 0 and 0x1EF8 = no voice):
 *   byte < 0x80  Note: note, then a length byte (ticks; OR-ed with the high byte a LengthHigh left).
 *   byte >= 0x80 command by low nibble: 0 Rest (length byte), 1 Jump (s32 from the operand's own address), 2 Call (same,
 *   pushes), 3 Return, 4 LoopStart (u16 count), 5 LoopEnd, 6 Instrument (s32 to a range table), 7 LengthHigh (1),
 *   8 SlideSet (step, delay), 9 SlideSteps (1), E Volume (1), F End; 0xA-0xD stop the 68000 in a loop (the song ends).
 * Instrument range table: u16 count, then 14-byte ranges (s32 sample offset from the range, u16 length words, u16 base,
 * u16 low, u16 high). The first range with low <= note <= high plays the sample with period = high word of the u32 at
 * periodTable - ((note - base) << 2); a note in no range plays nothing. The grid note is that period read through
 * periodToNote (428 = C-2, measured, not a base constant).
 *
 * The grid is one row per player interrupt of one song, all four voices walked together as ps_tick does:
 *  - Tempo: a u8 counts up from `tempo`; the tick that finds it 0 is skipped (no voice moves, the sound goes on). So tempo
 *    231 skips one tick in 26, and the first tick of a song whose tempo start is 0. A skipped tick is a blank row.
 *  - A rest, a note in no range and End show as a note off. A note or rest of length 0 takes no time and is not shown.
 *    The player also cuts every note on the last tick of its length; the grid does not mark that.
 *  - Instrument numbers are the player's own (instrument_number): the ranges of every table the songs select, in the order
 *    the songs select them.
 *  - Volume, SlideSteps and SlideSet show in the effect columns of the tick they run on. A slide's next SlideSet is read
 *    when the one before has run its delay, and shows on that tick.
 * Not in the grid: the player writes the sample's repeat only while bit 6 of voice 3's stack pointer is clear
 * (repeat_is_written), so most samples play once. That is sound, not pattern data.
 *
 * Layers (docs/FORMAT_COMMAND_STREAM_GRID.md): blockRows carry every stream a voice reaches byte-exact, one carrier cell
 * per byte (cutoff = 1, period = byte). A stored byte is played by every repeat that reaches it: `placements`, `effects`.
 */
import type { Pattern, TrackerCell } from '@/types';
import { cellFieldsEqual } from '@/engine/uade/UADEPatternEncoder';
import { periodToNote } from '@/lib/amiga/periodNotes';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { PS_FX } from './commandStreamEffectGlyphs';
import { EFFECT_SLOTS } from './paulRobothamGrid';

export const PAUL_SUMMERS_ROWS_PER_PATTERN = 64;
/** Entry 0 of the song table is no song: tune i of the file is table entry i + 1, and UADE counts the same way. */
export const PAUL_SUMMERS_FIRST_TUNE = 1;
// shortcut: a song that does not repeat within 60000 ticks (20 minutes) is cut there, raise it when one needs more
const MAX_TICKS = 60000;
const MAX_STEPS = 4096; // commands of one voice on one tick
const STACK_WORDS = 32;
const MIN_SIZE = 0xbb8;
const CODE_START = 0x28a;
const CHECK_WORDS = 10;
const PATCH_MIN_SIZE = 0x36b0;
const PATCH_AT = 0x360c;
const PATCH_WORD = 0xf87f;
const ENTRY_BYTES = 20;
const VOICE_NONE = 0x1ef8;
const MAX_SUBSONGS = 15;
const MAX_RANGE_TABLES = 16;
const DEFAULT_TIMER = 14187;
const MAX_SLIDE_STEPS = 0x40; // more make the slide's divisor 0, and the player never leaves its division loop
const REST_BYTE = 0x80;
const RANGE_BYTES = 14;
const OP_MOVE_SR = 0x46fc2700, OP_RTE = 0x4e73, OP_LEA = 0x41fa, OP_LEA_A2 = 0x45fa;
const OP_MULU = 0xc0fc, OP_NEG = 0x4480, OP_MOVE_B_88 = 0x117c0088;

const be16 = (b: Uint8Array, o: number): number => (o >= 0 && o + 1 < b.length ? (b[o] << 8) | b[o + 1] : -1);
const be32 = (b: Uint8Array, o: number): number => (o >= 0 && o + 3 < b.length ? ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0 : -1);

export interface PaulSummersTables {
  songTable: number; periodTable: number;
  /** Songs in the file: table entries 1..subsongs. */
  subsongs: number;
}

/** The eagleplayer image as the player sees it: the word at 0x360C is cleared (ps_module_parse). */
function playerImage(buf: Uint8Array): Uint8Array {
  const mem = new Uint8Array(buf);
  if (mem.length > PATCH_MIN_SIZE && be16(mem, PATCH_AT) === PATCH_WORD) { mem[PATCH_AT] = 0; mem[PATCH_AT + 1] = 0; }
  return mem;
}

/** Check2 + InitPlayer of the eagleplayer: the two tables, or null when the file is not a Paul Summers module. */
export function detectPaulSummers(buf: Uint8Array): PaulSummersTables | null {
  const mem = playerImage(buf);
  if (mem.length <= MIN_SIZE) return null;
  const findWord = (from: number, op: number): number => {
    for (let at = from; at + 1 < mem.length; at += 2) if (be16(mem, at) === op) return at + 2;
    return -1;
  };
  const target = (at: number): number => { const d = be16(mem, at); return d < 0 ? -1 : at + ((d << 16) >> 16); };
  const startOk = (from: number): boolean => { const at = findWord(from, OP_LEA); return at >= 0 && target(at) === 0; };
  let ok = false;
  for (let i = 0, at = CODE_START; i < CHECK_WORDS && !ok; i++, at += 2) {
    if (be32(mem, at) === OP_MOVE_SR) {
      for (let p = at; ; ) {
        if (be32(mem, p) <= 0) break; // next === 0 or past the image
        const w = be16(mem, p); p += 2;
        if (w !== OP_RTE) continue;
        const n = be16(mem, p); p += 2;
        if (n === OP_LEA) ok = startOk(p);
        if (n === OP_LEA || n < 0) break;
      }
      break;
    }
    if (be16(mem, at) === OP_LEA) {
      let p = at + 4;
      let moves = true;
      for (let m = 0; m < 4; m++) { if (be32(mem, p) !== OP_MOVE_B_88) { moves = false; break; } p += 6; }
      ok = moves && startOk(p);
      break;
    }
  }
  if (!ok) return null;
  let at = findWord(CODE_START, OP_LEA_A2);
  if (at < 0) return null;
  const afterSongs = target(at);
  at = findWord(at, OP_MULU);
  if (at < 0) return null;
  const factor = be16(mem, at - 8);
  at += 4;
  const songTable = target(at);
  if (songTable < 0 || factor < 0) return null;
  const bytes = afterSongs - songTable;
  let subsongs = 0;
  if (bytes < 0) subsongs = factor - 1;
  else if (bytes % ENTRY_BYTES === 0 && bytes / ENTRY_BYTES <= 0xffff) subsongs = bytes / ENTRY_BYTES - 1;
  if (subsongs < 1 || subsongs > MAX_SUBSONGS) return null;
  for (let s = 1; s <= subsongs; s++) {
    const t = be32(mem, songTable + s * ENTRY_BYTES + 16);
    if (t < 0) return null;
    const tempo = t >>> 24;
    if (tempo !== 0 && tempo < 0x80) return null;
  }
  at = findWord(at, OP_NEG);
  if (at < 0) return null;
  const periodTable = target(at + 2);
  return periodTable < 0 ? null : { songTable, periodTable, subsongs };
}

/** One past the last byte of a stream block: the scan follows the grammar to its first Jump, Return, End or stray byte. */
export function paulSummersStreamEnd(mem: Uint8Array, start: number): number {
  let pos = start;
  for (let guard = 0; guard < 65536 && pos < mem.length; guard++) {
    const op = mem[pos++];
    if (op < 0x80) { pos++; continue; }
    switch (op & 0xf) {
      case 0: case 7: case 9: case 14: pos += 1; continue;
      case 4: case 8: pos += 2; continue;
      case 2: case 6: pos += 4; continue;
      case 5: continue;
      case 1: pos += 4; break;
      default: break; // Return, End, unused
    }
    break;
  }
  return Math.min(pos, mem.length);
}

export function encodePaulSummersStream(rows: TrackerCell[]): Uint8Array {
  return Uint8Array.from(rows, c => (c.period ?? 0) & 0xff);
}

/** One play of a stored note or rest that takes time. */
export interface PaulSummersPlacement {
  voice: number; tick: number;
  /** File offset of the stored note or rest byte. */
  offset: number;
  /** The grid note; NOTE_OFF_VALUE for a rest and for a note no range plays. */
  note: number;
  /** Grid note minus the stored byte. */
  delta: number;
  /** 0 on a note off. */
  instrument: number;
  /** Address of the range table in force, 0 = none selected yet. */
  table: number;
}

/** A parameter byte shown in effect column `slot` of the cell at (voice, tick). */
export interface PaulSummersEffect { voice: number; tick: number; offset: number; effTyp: number; slot: number; value: number }

export interface PaulSummersGrid {
  patterns: Pattern[];
  voices: number;
  filePatternAddrs: number[];
  filePatternSizes: number[];
  trackMap: number[][];
  blockRows: TrackerCell[][];
  placements: PaulSummersPlacement[];
  effects: PaulSummersEffect[];
  ticks: number;
  /** The tick the song goes back to (a multiple of PAUL_SUMMERS_ROWS_PER_PATTERN), -1 when it ends. */
  loopTick: number;
  /** CIA timer value of one tick (709379 / timer = ticks per second). */
  timer: number;
  tables: PaulSummersTables;
  /** The range tables of all songs in the player's order; `first` = the grid number of a table's first range. */
  rangeTables: Array<{ at: number; first: number; count: number }>;
}

const emptyCell = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
const s16 = (v: number): number => (v << 16) >> 16;

interface Range { index: number; base: number }

/** The range of the table at `table` that plays the stored note `byte`: the first that holds it. */
function rangeOf(mem: Uint8Array, table: number, byte: number): Range | null {
  const count = be16(mem, table);
  for (let index = 0; index < count; index++) {
    const at = table + 2 + index * RANGE_BYTES;
    if (be16(mem, at + 12) < 0) return null;
    if (byte >= s16(be16(mem, at + 10)) && byte <= s16(be16(mem, at + 12))) return { index, base: s16(be16(mem, at + 8)) };
  }
  return null;
}

/** The grid note stored byte `byte` plays in `range`, or 0 when the byte has no period. */
function gridNoteOf(mem: Uint8Array, tables: PaulSummersTables, range: Range, byte: number): number {
  const period = be16(mem, tables.periodTable - ((byte - range.base) << 2));
  return period > 0 ? periodToNote(period) : 0;
}

/** What the walk reports: a timed note or rest, a parameter byte, a voice's End, a stream start reached, a table in force. */
interface Sink {
  item?(voice: number, tick: number, offset: number, byte: number, table: number): void;
  param?(voice: number, tick: number, offset: number, effTyp: number): void;
  end?(voice: number, tick: number): void;
  block?(start: number): void;
  table?(at: number): void;
}

/** paulsummers.c ps_tick from ps_start on, for table entry `entry`, until the song ends or its whole state comes back. */
function walkSong(mem: Uint8Array, tables: PaulSummersTables, entry: number, sink: Sink): { ticks: number; loopTick: number; timer: number } {
  const at = tables.songTable + entry * ENTRY_BYTES;
  const tempo = mem[at + 16];
  let counter = mem[at + 17];
  let fault = false;
  const u8 = (o: number): number => { if (o >= 0 && o < mem.length) return mem[o]; fault = true; return 0; };
  const s32 = (o: number): number => { u8(o); u8(o + 3); return be32(mem, o) | 0; };
  const voices = [0, 1, 2, 3].map((index) => {
    const offset = be32(mem, at + index * 4) | 0;
    const stopped = offset === 0 || offset === VOICE_NONE;
    const stream = stopped ? 0 : offset + tables.songTable;
    if (!stopped) sink.block?.(stream);
    return {
      index, stream, stack: [] as number[], length: 0, lengthHigh: 0, stopped, stopDone: false,
      active: false, sliding: false, script: 0, delay: 0, table: 0,
    };
  });
  type Voice = typeof voices[number];

  // set_length: the length byte behind a note or a rest.
  const timed = (v: Voice, tick: number, offset: number, byte: number): void => {
    v.length = v.lengthHigh | u8(offset + 1);
    v.lengthHigh = 0;
    v.stream = offset + 2;
    v.active = true;
    if (v.length > 0) sink.item?.(v.index, tick, offset, byte, v.table);
  };

  // read_stream: commands up to the next note or rest; false = the voice is done for this tick.
  const readStream = (v: Voice, tick: number): boolean => {
    for (let steps = 0; steps < MAX_STEPS && !fault; steps++) {
      const offset = v.stream, op = u8(offset), operand = offset + 1;
      if (op < 0x80) {
        if (!v.table) fault = true; // the player has no range table to read
        else timed(v, tick, offset, op);
        return !fault;
      }
      v.stream = operand;
      switch (op & 0xf) {
        case 0: timed(v, tick, offset, op); return !fault;
        case 1: v.stream = operand + s32(operand); sink.block?.(v.stream); break;
        case 2:
          if (v.stack.length >= STACK_WORDS) { fault = true; break; }
          v.stack.push(operand + 4);
          v.stream = operand + s32(operand);
          sink.block?.(v.stream);
          break;
        case 3: if (v.stack.length) v.stream = v.stack.pop()!; else fault = true; break;
        case 4:
          if (v.stack.length + 2 > STACK_WORDS) { fault = true; break; }
          v.stream = operand + 2;
          v.stack.push(v.stream, (u8(operand) << 8) | u8(operand + 1));
          break;
        case 5: {
          if (v.stack.length < 2) { fault = true; break; }
          const left = (v.stack.pop()! - 1) & 0xffff, start = v.stack.pop()!;
          if (left !== 0) { v.stack.push(start, left); v.stream = start; }
          break;
        }
        case 6: v.table = operand + s32(operand); v.stream = operand + 4; break;
        case 7: v.lengthHigh = u8(operand) << 8; v.stream = operand + 1; break;
        case 8:
          v.stream = operand + 2;
          if (v.sliding) break; // the slide of this note is set: these bytes are its script
          v.sliding = true;
          v.delay = v.lengthHigh | u8(operand + 1);
          v.lengthHigh = 0;
          v.script = v.stream;
          sink.param?.(v.index, tick, operand, PS_FX.slideStep);
          sink.param?.(v.index, tick, operand + 1, PS_FX.slideDelay);
          break;
        case 9: v.stream = operand + 1; sink.param?.(v.index, tick, operand, PS_FX.slideSteps); break;
        case 14: v.stream = operand + 1; sink.param?.(v.index, tick, operand, PS_FX.volume); break;
        case 15: v.stopped = true; sink.end?.(v.index, tick); return false;
        default: fault = true;
      }
    }
    fault = true;
    return false;
  };

  // run_slide and read_slide_script: the delay, then the next step of the slide's script (F7 length high, F8 step delay).
  const runSlide = (v: Voice, tick: number): void => {
    if (v.delay !== 0 && --v.delay !== 0) return;
    let p = v.script;
    for (let steps = 0; steps < MAX_STEPS && !fault; steps++) {
      const mark = u8(p++);
      if (mark === 0xf7) { v.lengthHigh = u8(p++) << 8; continue; }
      if (mark !== 0xf8) { v.sliding = false; return; }
      sink.param?.(v.index, tick, p, PS_FX.slideStep);
      sink.param?.(v.index, tick, p + 1, PS_FX.slideDelay);
      v.delay = v.lengthHigh | u8(p + 1);
      v.lengthHigh = 0;
      v.script = p + 2;
      return;
    }
    fault = true;
  };

  const runVoice = (v: Voice, tick: number): void => {
    if (v.stopped) { v.stopDone = true; return; }
    let read = !v.active;
    for (let passes = 0; ; passes++) {
      if (read) {
        v.sliding = false;
        v.active = false;
        if (passes > MAX_STEPS) fault = true;
        if (fault || !readStream(v, tick)) return;
      }
      read = true;
      if (v.length !== 0) break;
    }
    if (--v.length === 0) { v.sliding = false; v.active = false; }
    if (v.sliding) runSlide(v, tick);
  };

  // The song repeats from the first tick whose whole state came before. The loop start is moved to a pattern border, and
  // the ticks before that border are played again at the end.
  const R = PAUL_SUMMERS_ROWS_PER_PATTERN;
  const seen = new Map<string, number>();
  let tick = 0, end = MAX_TICKS, loopTick = -1;
  for (; tick < end && !fault; tick++) {
    if (loopTick < 0) {
      const key = `${counter}|${voices.map((v) => (v.stopped ? '' : [v.stream, v.length, v.lengthHigh, v.active, v.sliding, v.script, v.delay, v.table, v.stack].join())).join('|')}`;
      const first = seen.get(key);
      if (first !== undefined) {
        loopTick = Math.ceil(first / R) * R;
        end = loopTick + tick - first;
        if (tick >= end) break;
      } else seen.set(key, tick);
    }
    if (tempo !== 0 && counter === 0) { counter = tempo; continue; } // tempo_runs: this tick is skipped
    if (tempo !== 0) counter = (counter + 1) & 0xff;
    for (const v of voices) runVoice(v, tick);
    for (const v of voices) if (v.table) sink.table?.(v.table);
    if (voices.every((v) => v.stopDone)) break;
  }
  return { ticks: Math.max(1, tick), loopTick, timer: Math.max(0, be16(mem, at + 18)) || DEFAULT_TIMER };
}

/** collect_range_tables: the range tables the songs select, in the order of the player's dry run. */
function rangeTablesOf(mem: Uint8Array, tables: PaulSummersTables): PaulSummersGrid['rangeTables'] {
  const found = new Set<number>();
  for (let s = 1; s <= tables.subsongs; s++) walkSong(mem, tables, s, { table: (at) => { if (found.size < MAX_RANGE_TABLES) found.add(at); } });
  let first = 1;
  return [...found].map((at) => {
    const table = { at, first, count: Math.max(0, be16(mem, at)) };
    first += table.count;
    return table;
  });
}

/** Does tune `subsong` (0-based) play a note? The walk decides, never the header. */
export function paulSummersSubsongAudible(buf: Uint8Array, subsong: number): boolean {
  const tables = detectPaulSummers(buf);
  if (!tables || subsong >= tables.subsongs) return false;
  const mem = playerImage(buf);
  let heard = false;
  walkSong(mem, tables, subsong + PAUL_SUMMERS_FIRST_TUNE, { item: (_v, _t, _o, byte, table) => { heard ||= byte < 0x80 && rangeOf(mem, table, byte) !== null; } });
  return heard;
}

/** Build the grid of tune `subsong` (0-based); null when the file is not a Paul Summers module or has no such tune. */
export function buildPaulSummersGrid(buf: Uint8Array, sourceFile: string, subsong = 0): PaulSummersGrid | null {
  const tables = detectPaulSummers(buf);
  if (!tables || subsong < 0 || subsong >= tables.subsongs) return null;
  const mem = playerImage(buf);
  const rangeTables = rangeTablesOf(mem, tables);

  const blockRows: TrackerCell[][] = [];
  const addrs: number[] = [];
  const sizes: number[] = [];
  const placements: PaulSummersPlacement[] = [];
  const effects: PaulSummersEffect[] = [];
  const timelines: TrackerCell[][] = [[], [], [], []];
  const cellAt = (voice: number, tick: number): TrackerCell => (timelines[voice][tick] ??= emptyCell());

  const { ticks, loopTick, timer } = walkSong(mem, tables, subsong + PAUL_SUMMERS_FIRST_TUNE, {
    block: (start) => {
      if (addrs.includes(start) || start < 0 || start >= mem.length) return;
      const end = paulSummersStreamEnd(mem, start);
      blockRows.push(Array.from(buf.subarray(start, end), byte => ({ ...emptyCell(), cutoff: 1, period: byte })));
      addrs.push(start);
      sizes.push(end - start);
    },
    item: (voice, tick, offset, byte, table) => {
      const range = byte < 0x80 ? rangeOf(mem, table, byte) : null;
      const note = range ? gridNoteOf(mem, tables, range, byte) : NOTE_OFF_VALUE;
      if (note === 0) return; // the byte has no period in the table: nothing to show
      const instrument = range ? (rangeTables.find((t) => t.at === table)?.first ?? 1) + range.index : 0;
      Object.assign(cellAt(voice, tick), { note, instrument });
      placements.push({ voice, tick, offset, note, delta: note - byte, instrument, table });
    },
    param: (voice, tick, offset, effTyp) => {
      const cell = cellAt(voice, tick);
      const slot = EFFECT_SLOTS.findIndex(([typ]) => !cell[typ]);
      if (slot < 0) return;
      cell[EFFECT_SLOTS[slot][0]] = effTyp;
      cell[EFFECT_SLOTS[slot][1]] = mem[offset];
      effects.push({ voice, tick, offset, effTyp, slot, value: mem[offset] });
    },
    end: (voice, tick) => { cellAt(voice, tick).note = NOTE_OFF_VALUE; },
  });

  const R = PAUL_SUMMERS_ROWS_PER_PATTERN;
  const patterns: Pattern[] = Array.from({ length: Math.ceil(ticks / R) }, (_, p) => {
    const length = Math.min(R, ticks - p * R);
    return {
      id: `pattern-${p}`, name: `Pattern ${p}`, length,
      channels: timelines.map((line, ch) => ({
        id: `channel-${ch}`, name: `Voice ${ch + 1}`, muted: false, solo: false, collapsed: false,
        volume: 100, pan: 0, instrumentId: null, color: null,
        rows: Array.from({ length }, (_, r) => ({ ...(line[p * R + r] ?? emptyCell()) })),
      })),
      importMetadata: {
        sourceFormat: 'MOD' as const, sourceFile, importedAt: new Date().toISOString(),
        originalChannelCount: 4, originalPatternCount: blockRows.length,
        originalInstrumentCount: rangeTables.reduce((n, t) => n + t.count, 0),
      },
    };
  });
  const blockAt: number[][] = [[], [], [], []];
  for (const pl of placements) {
    const p = Math.floor(pl.tick / R);
    blockAt[pl.voice][p] ??= addrs.findIndex((a, i) => pl.offset >= a && pl.offset < a + sizes[i]);
  }
  const trackMap = patterns.map((_, p) => [0, 1, 2, 3].map(v => blockAt[v][p] ?? -1));
  return { patterns, voices: 4, filePatternAddrs: addrs, filePatternSizes: sizes, trackMap, blockRows, placements, effects, ticks, loopTick, timer, tables, rangeTables };
}

export interface PaulSummersEditResult { data: Uint8Array; patched: number; warnings: string[] }

/**
 * Write the grid's edits into the module, all in place, so an unedited export is byte-identical. A changed note becomes the
 * stored byte the table in force plays as that note on the cell's instrument. A rest is a byte in the same place: a note
 * typed on it replaces it, and a note off typed on a note becomes one. A changed effect value goes into its parameter byte.
 * Cells that play one byte must agree, else the byte is left and a warning returned. Lengths are not written.
 */
export function applyPaulSummersGridEdits(source: Uint8Array, edited: readonly Pattern[], subsong = 0): PaulSummersEditResult {
  const base = buildPaulSummersGrid(source, '', subsong);
  const out = new Uint8Array(source);
  const warnings: string[] = [];
  if (!base) return { data: out, patched: 0, warnings: ['the module is not a Paul Summers module'] };
  const mem = playerImage(source);
  const R = PAUL_SUMMERS_ROWS_PER_PATTERN;
  const cellAt = (voice: number, tick: number): TrackerCell | undefined => edited[Math.floor(tick / R)]?.channels[voice]?.rows[tick % R];
  const wanted = new Map<number, Set<number>>();
  const want = (offset: number, byte: number): void => { wanted.set(offset, (wanted.get(offset) ?? new Set<number>()).add(byte)); };
  const byteOf = (note: number, instrument: number, table: number): number => {
    const first = base.rangeTables.find((t) => t.at === table)?.first;
    if (first === undefined) return -1;
    for (let byte = 0; byte < 0x80; byte++) {
      const range = rangeOf(mem, table, byte);
      if (range && (!instrument || first + range.index === instrument) && gridNoteOf(mem, base.tables, range, byte) === note) return byte;
    }
    return -1;
  };

  // The form exportedEditRefusal.ts looks a cell up by.
  const whereOf = (voice: number, tick: number): string => `Paul Summers voice ${voice + 1}, pattern ${Math.floor(tick / R)}, row ${tick % R}`;

  const placed = new Set<string>();
  for (const pl of base.placements) {
    placed.add(`${pl.voice}:${pl.tick}`);
    const cell = cellAt(pl.voice, pl.tick);
    if (!cell) continue;
    const where = whereOf(pl.voice, pl.tick);
    if (cell.note === pl.note && (cell.instrument ?? 0) === pl.instrument) continue;
    if (cell.note === NOTE_OFF_VALUE) {
      if (pl.note !== NOTE_OFF_VALUE) want(pl.offset, REST_BYTE);
      else warnings.push(`${where}: a rest has no instrument; it is not written`);
      continue;
    }
    if (!cell.note) { warnings.push(`${where}: a stored note can only be changed or made a rest (note off); it is not written`); continue; }
    const byte = byteOf(cell.note, cell.instrument || pl.instrument, pl.table);
    if (byte >= 0) want(pl.offset, byte);
    else warnings.push(`${where}: the instrument table in force does not play this note on instrument ${cell.instrument || pl.instrument}; it is not written`);
  }
  const slots = new Map<string, number[]>();
  for (const fx of base.effects) {
    const key = `${fx.voice}:${fx.tick}`;
    slots.set(key, [...(slots.get(key) ?? []), fx.slot]);
    const cell = cellAt(fx.voice, fx.tick);
    if (!cell) continue;
    const [typKey, valKey] = EFFECT_SLOTS[fx.slot];
    const value = cell[valKey] ?? 0;
    const where = whereOf(fx.voice, fx.tick);
    if (cell[typKey] !== fx.effTyp) warnings.push(`${where}: the command in effect column ${fx.slot + 1} cannot be changed or removed; it is not written`);
    else if (value === fx.value) continue;
    else if (fx.effTyp === PS_FX.slideSteps && value > MAX_SLIDE_STEPS) warnings.push(`${where}: a slide has at most ${MAX_SLIDE_STEPS} steps; it is not written`);
    else want(fx.offset, value & 0xff);
  }
  let patched = 0;
  for (const [offset, bytes] of wanted) {
    if (bytes.size > 1) { warnings.push(`stream byte ${offset}: cells that play it were edited to different values; not written`); continue; }
    const [byte] = bytes;
    out[offset] = byte;
    patched++;
  }
  edited.forEach((pat, p) => pat.channels.forEach((chn, v) => chn.rows.forEach((cell, r) => {
    const key = `${v}:${p * R + r}`;
    const a: TrackerCell = { ...cell }, b: TrackerCell = { ...(base.patterns[p]?.channels[v]?.rows[r] ?? emptyCell()) };
    if (placed.has(key)) { a.note = b.note = 0; a.instrument = b.instrument = 0; }
    for (const slot of slots.get(key) ?? []) for (const k of EFFECT_SLOTS[slot]) { a[k] = 0; b[k] = 0; }
    if (!cellFieldsEqual(a, b)) warnings.push(`${whereOf(v, p * R + r)}: the module has no note or command stored for this; it is not written`);
  })));
  return { data: out, patched, warnings };
}
