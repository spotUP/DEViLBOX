/**
 * markCookseyGrid.ts - the Mark Cooksey tracker grid, read from the module's own per-channel command streams.
 *
 * Two players. The old one (mco. data files, starting 601A) is described above oldPlayerReader below. The new one is
 * read from the replayer code inside the module itself (the "new format", files starting D040 D040 4EFB; the Wanted
 * Team eagleplayer third-party/uade-3.05/amigasrc/players/wanted_team/Mark_Cooksey_Don_Adan/Mark Cooksey_v2.asm calls
 * it with d0 = (subsong << 16) | 1 to start music and d0 = 0 every 50 Hz frame to play):
 *   - `jmp (pc,d0)` at offset 4 indexes a table of `bra` entries at 6 + displacement byte: 0 play, 1 music init.
 *   - Music init: the first `lea (pc),a1` is the song table, 16 bytes per subsong = four longs, one per Paula channel
 *     0..3; a long L at address A starts the channel's stream at A + L (0 = channel unused). The channel counter starts
 *     at 0, so the first frame reads.
 *   - Play, per channel: `subq.w #1,counter; bhi skip` - the channel reads when the counter reaches 0 (or wraps from
 *     0), so a duration d lasts max(d, 1) frames. One grid row = one frame.
 *   - Stream bytes (op = byte & 0x7F): below 0x60 a note: [note, instrument, duration, x]; the pitch is the period
 *     table word at (note + transpose) * 4 times the instrument's base period, >> 16. Ends the frame.
 *     0x60 rest [op, duration hi, duration lo, x], ends the frame. 0x63 volume (1 arg). 0x64 call [op, sub, transpose]
 *     (plays once), 0x65 call [op, sub, transpose, repeats] (plays repeats + 1 times); the sub table entry i is
 *     table + 2i + its signed word; transpose is set (not added). 0x66 return (repeat or pop; clears transpose).
 *     0x67 channel off. 0x68 jump [op, s16]: target = op address + s16 (the song loop when backwards). 0x69
 *     portamento (1 arg). 0x6B portamento off. Every other op loops on itself in the replayer (a hang), so the walk
 *     stops there.
 *   - Instrument record (play routine `lea (pc),a0; add.w d1,d1; adda.w d1,a0; adda.w (a0),a0`): longs sample, loop,
 *     env, env; words +16, +18, +20, +22. The base period is +20 when the sample long is set, else +22.
 *
 * Layers (docs/FORMAT_COMMAND_STREAM_GRID.md): `blockRows` carry every stream start a channel reaches (main stream,
 * jump targets, subroutines) byte-exact to its first ending command, one carrier cell per byte (cutoff = 1,
 * period = byte). The display grid is one row per frame. A note byte is played from every call and repeat that
 * reaches it, so `placements` lists each of them with its delta (grid note minus stored byte, for the transpose and
 * instrument in force); the period table has four steps per semitone, so one byte step is one semitone.
 */
import type { Pattern, TrackerCell } from '@/types';
import { cellFieldsEqual } from '@/engine/uade/UADEPatternEncoder';
import { periodToGridNote } from '@/lib/amiga/periodNotes';

export const MARK_COOKSEY_ROWS_PER_PATTERN = 64;
// A runaway guard only (about 2 hours at 50 Hz).
const MAX_TICKS = 360000;
const COMMAND_LIMIT = 4096;
const NOTE_OPS = 0x60;
const MAX_NOTE_BYTE = 0x5f;
const MAX_DEPTH = 16;

const u16 = (b: Uint8Array, o: number): number => (o >= 0 && o + 1 < b.length ? (b[o] << 8) | b[o + 1] : 0);
const u32 = (b: Uint8Array, o: number): number => ((u16(b, o) << 16) | u16(b, o + 2)) >>> 0;
const s16 = (v: number): number => (v << 16) >> 16;
const s8 = (v: number): number => (v << 24) >> 24;

/** Bytes an op takes, op byte included (0 for an op the replayer hangs on). */
const opSize = (op: number): number => {
  if (op < NOTE_OPS || op === 0x60 || op === 0x65) return 4;
  if (op === 0x64 || op === 0x68) return 3;
  if (op === 0x63 || op === 0x69) return 2;
  if (op === 0x66 || op === 0x67 || op === 0x6b) return 1;
  return 0;
};

/** First `lea (pc),aN` (opcode word `lea`) at or after `from` followed by `tail` words; returns its target or -1. */
function findLea(buf: Uint8Array, from: number, to: number, lea: number, tail: number[]): number {
  for (let o = from; o + 4 + tail.length * 2 <= Math.min(to, buf.length); o += 2) {
    if (u16(buf, o) !== lea) continue;
    if (tail.every((w, i) => u16(buf, o + 4 + i * 2) === w)) return o + 2 + s16(u16(buf, o + 2));
  }
  return -1;
}

export interface MarkCookseyTables {
  song: number; sub: number; instrument: number; period: number;
  /** Address the instrument record's sample and loop longs are relative to (`lea (pc),a1; move.l (a0)+,d0; beq; add.l a1,d0`). */
  sampleBase: number;
  /** Per voice, the volume scale in the replayer's variables at module start (record + 0x48); notes play at it until a 0x63 volume op. */
  voiceScale: number[];
}

/** The replayer's tables, located from its own code; null when the module is not the D040 D040 4EFB format. */
export function findMarkCookseyTables(buf: Uint8Array): MarkCookseyTables | null {
  if (buf.length < 64 || u16(buf, 0) !== 0xd040 || u16(buf, 2) !== 0xd040 || u16(buf, 4) !== 0x4efb) return null;
  const base = 6 + s8(buf[7]);
  const entry = (k: number): number => {
    const at = base + 4 * k;
    return u16(buf, at) === 0x6000 ? at + 2 + s16(u16(buf, at + 2)) : -1;
  };
  const play = entry(0), init = entry(1);
  if (play < 0 || init < 0) return null;
  const song = findLea(buf, init, init + 64, 0x43fa, []);
  const span = Math.min(buf.length, play + 0x800); // covers the tick's 0x600 code span
  const sub = findLea(buf, play, span, 0x41fa, [0xd040, 0xd0c0, 0xd0d0]);
  const instrument = findLea(buf, play, span, 0x41fa, [0xd241, 0xd0c1, 0xd0d0]);
  const period = findLea(buf, play, span, 0x41fa, [0x302d, 0x005c, 0xd040]);
  const sampleBase = findLea(buf, play, span, 0x43fa, [0x2018, 0x6702, 0xd089]);
  if ([song, sub, instrument, period, sampleBase].some(a => a <= 0 || a >= buf.length)) return null;
  // the variables record of voice i: `lea (pc),a3` (+4 header) stepped by the tick's `lea -N(a5),a5`
  const state = findLea(buf, play, span, 0x47fa, []);
  let stride = 0;
  for (let o = play; o + 4 <= span; o += 2) if (u16(buf, o) === 0x4bed) { stride = -s16(u16(buf, o + 2)); break; }
  const voiceScale = [0, 1, 2, 3].map(v => state > 0 && stride > 0 && state + 4 + v * stride + 0x4a <= buf.length ? u16(buf, state + 4 + v * stride + 0x48) : 0);
  return { song, sub, instrument, period, sampleBase, voiceScale };
}

export function encodeMarkCookseyStream(rows: TrackerCell[]): Uint8Array {
  return Uint8Array.from(rows, c => (c.period ?? 0) & 0xff);
}

export interface MarkCookseyPlacement {
  voice: number; tick: number;
  /** File offset of the stored note byte. */
  offset: number;
  note: number;
  /** The voice's volume scale in force (the 0x63 op's byte, else the start snapshot). */
  scale: number;
  /** Grid note minus the stored byte, for the transpose and instrument in force. */
  delta: number;
  instrument: number;
  /** Stored bytes per grid note step (the old player's period byte moves 2 per semitone); 1 when absent. */
  byteStep?: number;
  /** Stored byte range that still plays a note of the table for the transpose in force; 0..0x5F when absent. */
  minByte?: number;
  maxByte?: number;
  /** The Paula period the replayer writes (table word * base period >> 16), when it is off the grid note's; new player only. */
  period?: number;
  /** The old player's 04 retune: a new period on the sounding sample, not restarted (its cell carries tone portamento 300). */
  retune?: boolean;
}

export interface MarkCookseyGrid {
  patterns: Pattern[];
  voices: number;
  filePatternAddrs: number[];
  filePatternSizes: number[];
  trackMap: number[][];
  blockRows: TrackerCell[][];
  placements: MarkCookseyPlacement[];
  ticks: number;
}

const emptyCell = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

interface Frame { start: number; ret: number; count: number; kind: 'call' | 'loop' | 'mark' }
interface VoiceWalk {
  pc: number; stack: Frame[]; stackBytes: number; transpose: number; scale: number; instrument: number;
  tick: number; active: boolean; ended: boolean;
}

/** One replayer's reading of its streams; the walk, the timeline and the patterns are shared. */
interface StreamReader {
  /** Per voice, the file offset its stream starts at (null: voice unused). */
  starts: Array<number | null>;
  scale: number[];
  /** Bytes the op at `at` takes, op byte included (0 for an op the replayer does not run). */
  opSize: (at: number) => number;
  /** The op at `at` ends a carrier block (return, end, jump). */
  endsBlock: (at: number) => boolean;
  /** Read one frame of `w` (until a note or rest); returns its duration, or 0 when the voice stopped. */
  step: (voice: number, w: VoiceWalk, blockOf: (start: number) => void, place: (w: VoiceWalk, pl: NotePlace) => void) => number;
}
type NotePlace = Omit<MarkCookseyPlacement, 'voice' | 'tick' | 'scale'>;

/** The D040 D040 4EFB replayer (see the file header). */
function newPlayerReader(buf: Uint8Array, t: MarkCookseyTables, subsong: number): StreamReader {
  const basePeriod = (instr: number): number => {
    const rec = t.instrument + 2 * instr + s16(u16(buf, t.instrument + 2 * instr));
    if (rec < 0 || rec + 24 > buf.length) return 0;
    return u32(buf, rec) !== 0 ? u16(buf, rec + 20) : u16(buf, rec + 22);
  };
  const paulaPeriod = (index: number, instr: number): number => {
    const w = t.period + ((index * 4) & 0xffff) * 2;
    if (index < 0 || w + 2 > buf.length) return 0;
    return Math.floor((u16(buf, w) * basePeriod(instr)) / 65536);
  };
  const step: StreamReader['step'] = (_voice, w, blockOf, place) => {
    for (let guard = 0; guard < COMMAND_LIMIT; guard++) {
      const at = w.pc;
      const byte = buf[at] ?? 0x7f;
      const op = byte & 0x7f;
      if (opSize(op) === 0 || at + opSize(op) > buf.length) break;
      w.pc += opSize(op);
      if (op < NOTE_OPS) {
        const instr = buf[at + 1];
        if (byte <= MAX_NOTE_BYTE) {
          const period = paulaPeriod(byte + w.transpose, instr), note = periodToGridNote(period);
          if (note > 0) place(w, { offset: at, note, delta: note - byte, instrument: instr + 1, period });
        }
        return Math.max(buf[at + 2], 1);
      }
      switch (op) {
        case 0x60: return Math.max(u16(buf, at + 1), 1);
        case 0x64: case 0x65: {
          if (w.stack.length >= MAX_DEPTH) break;
          const idx = buf[at + 1];
          const start = t.sub + 2 * idx + s16(u16(buf, t.sub + 2 * idx));
          if (start <= 0 || start >= buf.length) break;
          w.transpose = s8(buf[at + 2]);
          w.stack.push({ start, ret: w.pc, count: op === 0x65 ? buf[at + 3] : 0, kind: 'call' });
          w.pc = start;
          blockOf(start);
          continue;
        }
        case 0x66: {
          const f = w.stack[w.stack.length - 1];
          if (!f) break;
          f.count = (f.count - 1) & 0xffff;
          if (f.count !== 0xffff) { w.pc = f.start; continue; }
          w.stack.pop();
          w.pc = f.ret;
          w.transpose = 0;
          continue;
        }
        case 0x67: w.active = false; w.ended = true; return 0;
        case 0x68: {
          const target = at + s16(u16(buf, at + 1));
          if (target <= 0 || target >= buf.length) break;
          if (w.stack.length === 0 && target <= at) w.ended = true;
          w.pc = target;
          blockOf(target);
          continue;
        }
        case 0x63: w.scale = buf[at + 1]; continue;
        default: continue; // 0x69 / 0x6B portamento
      }
      break;
    }
    w.active = false; w.ended = true;
    return 0;
  };
  return {
    starts: [0, 1, 2, 3].map(ch => {
      const at = t.song + subsong * 16 + ch * 4;
      const rel = u32(buf, at);
      const pc = (at + rel) >>> 0;
      return rel === 0 || pc >= buf.length ? null : pc;
    }),
    scale: t.voiceScale,
    opSize: at => opSize(buf[at] & 0x7f),
    endsBlock: at => [0x66, 0x67, 0x68].includes(buf[at] & 0x7f),
    step,
  };
}

/*
 * The old player (mco. data files; UADE "Mark_Cooksey_Old", translated verbatim in
 * third-party/nuade/players/markcooksey_old/markcooksey_old.c). The file is an Atari ST executable: 0x601A, the text
 * size (equal to the file size but for the low byte), zeros; byte 0x20 is 0 (the eagleplayer's Check2). The data starts
 * at 0x1C: long +0 the sub-sequence table (words, each the distance of a sequence from the table; the call byte is the
 * byte offset into it), long +4 the sample table (longs from the table; a sample is a word count, then 8-bit data),
 * then 16 bytes per subsong, a long per voice: the data offset of its stream. All offsets are from 0x1C.
 * A command byte is the offset into a table of `bra.w` entries: 00 note [period byte, duration], 04 retune [period
 * byte, duration] (new period, the sample is not restarted), 08 instrument [sample table byte offset], 0C volume
 * [value; Paula volume = value * 4], 10 rest [s8 duration], 14 silent rest [duration], 18 end, 1C call [sequence],
 * 20 return (clears transpose), 24 loop begin [count], 28 loop end, 2C call transposed [s8 transpose, sequence],
 * 30 mark, 34 goto (to the frame on top of the stack: the mark, so the song loop). A duration of 0 or below stops the
 * voice. The stack is 40 bytes: loop frames take 6, the others 4. The period byte plus the transpose is a byte offset
 * from the period table of the eagleplayer's replayer, which is not in the file: Mark_Cooksey_Old at 0x55A holds two
 * words below the table origin (`lea $55E(pc),a4` at 0x4CA, the note command), then 38 words; one semitone is 2 bytes.
 */
const MCO_DATA = 0x1c;
const MCO_PERIODS = [
  0x0358, 0x0328, 0x02fa, 0x02d0, 0x02a6, 0x0280, 0x025c, 0x023a, 0x021a, 0x01fc, 0x01e0, 0x01c5, 0x01ac, 0x0194,
  0x017d, 0x0168, 0x0153, 0x0140, 0x012e, 0x011d, 0x010d, 0x00fe, 0x00f0, 0x00e2, 0x00d6, 0x00ca, 0x00be, 0x00b4,
  0x00a9, 0x00a0, 0x0097, 0x008e, 0x0086, 0x007f, 0x0078, 0x0071, 0x006b, 0x0065, 0x005f, 0x005a,
];
/** Byte offset of MCO_PERIODS[0] from the table origin. */
const MCO_PERIOD_FIRST = -4;
const MCO_PERIOD_LAST = MCO_PERIOD_FIRST + 2 * (MCO_PERIODS.length - 1);
const MCO_OP_SIZE = [3, 3, 2, 2, 2, 2, 1, 2, 1, 2, 1, 3, 1, 1];
const MCO_STACK_BYTES = 40;
/** The voice volumes of the eagleplayer's replayer at start (it plays at them until a volume command). */
const MCO_START_VOLUME = [0x14, 0x14, 0x1c, 0x30];

export interface MarkCookseyOldTables { song: number; sequences: number; samples: number }

/** The old player's tables (file offsets); null when the file is not an mco. data file. */
export function findMarkCookseyOldTables(buf: Uint8Array): MarkCookseyOldTables | null {
  if (buf.length < MCO_DATA + 24 || buf[0] !== 0x60 || buf[0x20] !== 0) return null;
  if ((u32(buf, 2) & ~0xff) >>> 0 !== (buf.length & ~0xff) >>> 0) return null;
  const sequences = MCO_DATA + u32(buf, MCO_DATA), samples = MCO_DATA + u32(buf, MCO_DATA + 4);
  const firstStream = u32(buf, MCO_DATA + 8);
  if (sequences >= buf.length || samples >= buf.length || firstStream < 24 || MCO_DATA + firstStream >= buf.length) return null;
  return { song: MCO_DATA + 8, sequences, samples };
}

function oldPlayerReader(buf: Uint8Array, t: MarkCookseyOldTables, subsong: number): StreamReader {
  const size = (at: number): number => (buf[at] % 4 === 0 && buf[at] / 4 < MCO_OP_SIZE.length ? MCO_OP_SIZE[buf[at] / 4] : 0);
  const stop = (w: VoiceWalk): number => { w.active = false; w.ended = true; return 0; };
  const push = (w: VoiceWalk, f: Frame): boolean => {
    const bytes = f.kind === 'loop' ? 6 : 4;
    if (w.stackBytes + bytes > MCO_STACK_BYTES) return false;
    w.stack.push(f); w.stackBytes += bytes;
    return true;
  };
  const pop = (w: VoiceWalk): void => { w.stackBytes -= w.stack.pop()?.kind === 'loop' ? 6 : 4; };
  const step: StreamReader['step'] = (_voice, w, blockOf, place) => {
    for (let guard = 0; guard < COMMAND_LIMIT; guard++) {
      const at = w.pc, n = size(at);
      if (n === 0 || at + n > buf.length) break;
      const a1 = buf[at + 1], a2 = buf[at + 2];
      w.pc += n;
      const top = w.stack[w.stack.length - 1];
      switch (buf[at]) {
        case 0x00: case 0x04: {
          const index = w.transpose + a1;
          // an odd offset is an address error on the 68000; outside the table the replayer reads code words
          if ((a1 & 1) === 0 && (w.transpose & 1) === 0 && index >= MCO_PERIOD_FIRST && index <= MCO_PERIOD_LAST) {
            const note = periodToGridNote(MCO_PERIODS[(index - MCO_PERIOD_FIRST) / 2]);
            place(w, {
              offset: at + 1, note, delta: note - a1 / 2, instrument: w.instrument, byteStep: 2,
              minByte: Math.max(0, MCO_PERIOD_FIRST - w.transpose), maxByte: Math.min(0xfe, MCO_PERIOD_LAST - w.transpose),
              ...(buf[at] === 0x04 ? { retune: true } : {}),
            });
          }
          return a2 > 0 ? a2 : stop(w);
        }
        case 0x08: w.instrument = (a1 >> 2) + 1; continue;
        case 0x0c: w.scale = a1 * 4; continue;
        case 0x10: return s8(a1) > 0 ? s8(a1) : stop(w);
        case 0x14: return a1 > 0 ? a1 : stop(w);
        case 0x18: return stop(w);
        case 0x1c: case 0x2c: {
          const index = buf[at] === 0x2c ? a2 : a1;
          const start = t.sequences + s16(u16(buf, t.sequences + index));
          if (start <= 0 || start >= buf.length || !push(w, { start, ret: w.pc, count: 0, kind: 'call' })) break;
          if (buf[at] === 0x2c) w.transpose = s8(a1);
          w.pc = start;
          blockOf(start);
          continue;
        }
        case 0x20:
          if (!top || top.kind === 'loop') break;
          w.pc = top.ret; pop(w); w.transpose = 0;
          continue;
        case 0x24: if (!push(w, { start: w.pc, ret: 0, count: a1, kind: 'loop' })) break; continue;
        case 0x28:
          if (!top || top.kind !== 'loop') break;
          top.count = (top.count - 1) & 0xffff;
          if (top.count === 0) pop(w); else w.pc = top.start;
          continue;
        case 0x30: if (!push(w, { start: 0, ret: w.pc, count: 0, kind: 'mark' })) break; continue;
        case 0x34:
          if (!top || top.kind === 'loop') break;
          w.ended = true; // the replayer reports the song end here
          w.pc = top.ret;
          continue;
      }
      break;
    }
    return stop(w);
  };
  return {
    starts: [0, 1, 2, 3].map(ch => {
      const rel = u32(buf, t.song + subsong * 16 + ch * 4);
      return MCO_DATA + rel < buf.length ? MCO_DATA + rel : null;
    }),
    scale: MCO_START_VOLUME,
    opSize: size,
    endsBlock: at => [0x18, 0x20, 0x34].includes(buf[at]),
    step,
  };
}

/**
 * Subsongs of an old-player file: the 16-byte records run from data +8 up to the first stream (markcooksey_old.c
 * mco_load: (first stream - 8) / 16, at most 255). 0 for a new-player module (its song count is not read here yet,
 * so it keeps the single grid of subsong 0) or a file that is no Mark Cooksey module.
 */
export function markCookseySubsongCount(buf: Uint8Array): number {
  const old = findMarkCookseyTables(buf) ? null : findMarkCookseyOldTables(buf);
  if (!old) return 0;
  const count = Math.floor((u32(buf, old.song) - 8) / 16);
  return count > 0 && count <= 255 && old.song + count * 16 <= buf.length ? count : 0;
}

/** A subsong sounds when its walked grid has a note. */
export const markCookseySubsongAudible = (buf: Uint8Array, subsong: number): boolean =>
  (buildMarkCookseyGrid(buf, '', subsong)?.placements.length ?? 0) > 0;

/** Build the grid of `subsong` (0-based) of a Mark Cooksey module; null when it is not one the walk can read. */
export function buildMarkCookseyGrid(buf: Uint8Array, sourceFile: string, subsong = 0): MarkCookseyGrid | null {
  const t = findMarkCookseyTables(buf);
  const old = t ? null : findMarkCookseyOldTables(buf);
  if (subsong < 0 || (old && subsong > 0 && subsong >= markCookseySubsongCount(buf))) return null;
  const reader = t ? newPlayerReader(buf, t, subsong) : old ? oldPlayerReader(buf, old, subsong) : null;
  if (!reader) return null;

  const blockIndex = new Map<number, number>();
  const blockRows: TrackerCell[][] = [];
  const addrs: number[] = [];
  const sizes: number[] = [];
  const blockOf = (start: number): void => {
    if (blockIndex.has(start)) return;
    let end = start;
    for (let guard = 0; guard < COMMAND_LIMIT && end < buf.length; guard++) {
      const size = reader.opSize(end);
      if (size === 0) break;
      const ends = reader.endsBlock(end);
      end += size;
      if (ends) break;
    }
    end = Math.min(end, buf.length);
    blockIndex.set(start, blockRows.length);
    blockRows.push(Array.from(buf.subarray(start, end), byte => ({ ...emptyCell(), cutoff: 1, period: byte })));
    addrs.push(start);
    sizes.push(end - start);
  };

  const placements: MarkCookseyPlacement[] = [];
  const timelines: TrackerCell[][] = [[], [], [], []];
  const walks: Array<VoiceWalk | null> = reader.starts.map((pc, ch) => {
    if (pc === null) return null;
    blockOf(pc);
    return { pc, stack: [], stackBytes: 0, transpose: 0, scale: reader.scale[ch], instrument: 0, tick: 0, active: true, ended: false };
  });
  const step = (voice: number, w: VoiceWalk): number => reader.step(voice, w, blockOf, (pw, pl) => {
    // a retune keeps the sample playing: tone portamento with no speed reads as "no retrigger", the op byte stays 04
    timelines[voice][pw.tick] = { ...emptyCell(), note: pl.note, instrument: pl.instrument, ...(pl.retune ? { effTyp: 0x03 } : {}) };
    const { offset, note, delta, instrument, ...range } = pl;
    placements.push({ voice, tick: pw.tick, offset, note, scale: pw.scale, delta, instrument, ...range });
  });
  const runUntil = (voice: number, w: VoiceWalk, limit: number, firstPass: boolean): void => {
    while (w.active && w.tick < limit && !(firstPass && w.ended)) {
      const d = step(voice, w);
      if (d === 0) break;
      w.tick += d;
    }
  };
  walks.forEach((w, v) => { if (w) runUntil(v, w, MAX_TICKS, true); });
  if (placements.length === 0) return null;
  const ticks = Math.max(1, ...walks.map(w => (w ? Math.min(w.tick, MAX_TICKS) : 0)));
  // Shorter channels keep looping (their state carries on) until the longest pass is full.
  walks.forEach((w, v) => { if (w && w.active) runUntil(v, w, ticks, false); });
  // A note read on the last looping frame can lie past the grid.
  const kept = placements.filter(pl => pl.tick < ticks);

  const R = MARK_COOKSEY_ROWS_PER_PATTERN;
  const numPatterns = Math.ceil(ticks / R);
  const patterns: Pattern[] = Array.from({ length: numPatterns }, (_, p) => ({
    id: `pattern-${p}`, name: `Pattern ${p}`, length: R,
    channels: timelines.map((line, ch) => ({
      id: `channel-${ch}`, name: `Voice ${ch + 1}`, muted: false, solo: false, collapsed: false,
      volume: 100, pan: (ch === 0 || ch === 3) ? -50 : 50, instrumentId: null, color: null,
      rows: Array.from({ length: R }, (_, r) => ({ ...(line[p * R + r] ?? emptyCell()) })),
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const, sourceFile, importedAt: new Date().toISOString(),
      originalChannelCount: 4, originalPatternCount: blockRows.length, originalInstrumentCount: 0,
    },
  }));
  // Each voice's block at a pattern's first note: the stream a cell there was most likely read from.
  const blockAt: number[][] = [[], [], [], []];
  for (const pl of kept) {
    const block = addrs.findIndex((a, i) => pl.offset >= a && pl.offset < a + sizes[i]);
    const p = Math.floor(pl.tick / R);
    if (blockAt[pl.voice][p] === undefined && block >= 0) blockAt[pl.voice][p] = block;
  }
  const trackMap = patterns.map((_, p) => [0, 1, 2, 3].map(v => blockAt[v][p] ?? -1));
  return { patterns, voices: 4, filePatternAddrs: addrs, filePatternSizes: sizes, trackMap, blockRows, placements: kept, ticks };
}

export interface MarkCookseyEditResult { data: Uint8Array; patched: number; warnings: string[] }

/**
 * Write the grid's note edits into the module. Each changed note cell becomes its stored note byte (grid note minus the
 * delta in force) in place; cells that play the same byte must agree, else the byte is left and a warning returned.
 * Instruments are the note's own byte but also pick the base period, so they are not written.
 */
export function applyMarkCookseyGridEdits(source: Uint8Array, edited: Pattern[], subsong = 0): MarkCookseyEditResult {
  const base = buildMarkCookseyGrid(source, '', subsong);
  const out = new Uint8Array(source);
  const warnings: string[] = [];
  if (!base) return { data: out, patched: 0, warnings: ['the module is not a Mark Cooksey module this grid can read'] };
  const R = MARK_COOKSEY_ROWS_PER_PATTERN;
  const cellAt = (voice: number, tick: number): TrackerCell | undefined => edited[Math.floor(tick / R)]?.channels[voice]?.rows[tick % R];
  const placed = new Set<string>();
  const wanted = new Map<number, Set<number>>();
  for (const pl of base.placements) {
    placed.add(`${pl.voice}:${pl.tick}`);
    const cell = cellAt(pl.voice, pl.tick);
    if (!cell) continue;
    if ((cell.note ?? 0) !== pl.note) {
      const b = ((cell.note ?? 0) - pl.delta) * (pl.byteStep ?? 1);
      if ((cell.note ?? 0) > 0 && b >= (pl.minByte ?? 0) && b <= (pl.maxByte ?? MAX_NOTE_BYTE)) {
        if (!wanted.has(pl.offset)) wanted.set(pl.offset, new Set());
        wanted.get(pl.offset)!.add(b);
      } else warnings.push(`voice ${pl.voice + 1} tick ${pl.tick}: note ${cell.note} is outside the stored range or removes the note; not written`);
    }
    if ((cell.instrument ?? 0) !== pl.instrument) {
      warnings.push(`voice ${pl.voice + 1} tick ${pl.tick}: instrument edits are not written (the instrument is its own byte or command)`);
    }
  }
  let patched = 0;
  for (const [offset, set] of wanted) {
    if (set.size === 1) { out[offset] = [...set][0]; patched++; }
    else warnings.push(`stream byte ${offset}: cells that play it were edited to different notes; not written`);
  }
  let stray = 0;
  edited.forEach((pat, p) => pat.channels.forEach((chn, v) => chn.rows.forEach((cell, r) => {
    if (placed.has(`${v}:${p * R + r}`)) return;
    if (!cellFieldsEqual(cell, base.patterns[p]?.channels[v]?.rows[r] ?? emptyCell())) stray++;
  })));
  if (stray > 0) warnings.push(`${stray} edited cell(s) are not on a note; not written (the stream would change length)`);
  return { data: out, patched, warnings };
}
