/**
 * tonyWilliamsGrid.ts - the Tony Williams tracker grid, drawn from the tick walk.
 * Row === 50 Hz tick (docs/FORMAT_COMMAND_STREAM_GRID.md). The byte-exact export lives in the
 * layout's block carriers; each grid cell that came from a stream byte is recorded in `sources`
 * so a cell edit can be written back (tonyWilliamsEdits.ts).
 */
import type { Pattern, TrackerCell, ChannelData } from '@/types';
import { TW_FX } from './tonyWilliamsEffectGlyphs';
import { twInstrLo, type Tw87, type TwCmdProfile, type TwDialect, type TwEvent, type TwWalk } from './tonyWilliamsWalk';

export const TW_ROWS_PER_PATTERN = 64;
const EFFECT_SLOTS = 5;
/** Tracker note of table index 0 (ProTracker naming: 13 = C-1 = period 856, the table's first entry). */
export const TW_NOTE_BASE = 13;

type Fx = [effTyp: number, eff: number];

/** The effect-column entry a command shows, or null (notes, instrument and end-of-block are not effects). */
export function twCommandEffect(e: TwEvent, dialect: TwDialect = 1, op87: Tw87 = 'transpose', prof?: TwCmdProfile | null): Fx | null {
  const { op, args } = e.cmd;
  const a0 = args[0] ?? 0;
  if (op >= 0xe0) return [TW_FX.duration, op - 0xdf];
  // the player's own handler table (twCmdProfile) names transposes, rests and stops where its numbering differs from dialect 1
  const p = dialect === 2 ? undefined : prof?.get(op);
  if (p?.tr) return [TW_FX.transpose, a0];
  if (p?.end === 'time') return [TW_FX.rest, op & 15];
  if (p?.end === 'stop' || p?.end === 'block') return op === 0x80 ? null : [TW_FX.stop, op];
  if (p?.arpeggio) return [TW_FX.arpeggio, op & 15];
  // Shinobi and future basketball-3 have one more command before these: known by their place and operand count, not by the byte
  if (p && op >= 0x85 && op <= 0x90) {
    if (p.len === 5) return [TW_FX.vibrato, a0];
    if (prof?.get(op - 1)?.len === 5) return [TW_FX.vibratoOff, 0];
    if (p.len === 3 && prof?.get(op - 1)?.tr) return [TW_FX.slide, a0];
    return [TW_FX.flag, op];
  }
  if (dialect === 2) {
    if (op >= 0xa0 && op <= 0xbf) return [TW_FX.volume, op & 15];
    switch (op) {
      case 0x83: return [TW_FX.tie, 0];
      case 0x84: return [TW_FX.rest, 4];
      case 0x85: return [TW_FX.transpose, a0];
      case 0x86: return [TW_FX.slide, a0];
      case 0x87: case 0x88: case 0x89: case 0x8a: return [TW_FX.flag, op];
      case 0x8c: return [TW_FX.fade, 0];
      case 0x80: case 0x81: case 0x82: case 0x8b: return [TW_FX.stop, op];
      default: return null;
    }
  }
  if (op >= 0xb0 && op <= 0xbf) return [TW_FX.volume, op & 15];
  if (op >= 0xc0 && op <= 0xcf) return [TW_FX.envelope, op & 15];
  if (op >= 0xa0 && op <= 0xaf) return [TW_FX.arpeggio, op & 15];
  switch (op) {
    case 0x81: return [TW_FX.tie, 0];
    case 0x84: return [TW_FX.envelopeParams, a0];
    case 0x85: case 0x86: return [TW_FX.rest, op & 15];
    case 0x87: return op87 === 'rest' ? [TW_FX.rest, 7] : [TW_FX.transpose, a0];
    case 0x88: return [TW_FX.slide, a0];
    case 0x89: return [TW_FX.vibrato, a0];
    case 0x8a: return [TW_FX.vibratoOff, 0];
    case 0x8b: case 0x8c: case 0x8d: case 0x8e: case 0x8f: case 0x90: return [TW_FX.flag, op];
    case 0x91: case 0x92: return [TW_FX.volumeStep, op];
    case 0x93: return [TW_FX.fade, 0];
    case 0x82: case 0x83: case 0x94: return [TW_FX.stop, op];
    default: return null;
  }
}

/** A grid cell backed by a stream byte. */
export interface TwSource {
  pattern: number;
  channel: number;
  row: number;
  kind: 'note' | 'instrument' | 'effect';
  /** file offset of the command byte (note byte, D0 byte, or effect command byte); of the operand where that names the instrument */
  offset: number;
  /** the command byte; for an instrument the byte that selects the first one */
  op: number;
  /** effect: slot and effTyp shown; note: transpose in force */
  slot: number;
  effTyp: number;
  transpose: number;
  /** baseline value shown (note, instrument or eff) */
  value: number;
}

export interface TwGrid {
  patterns: Pattern[];
  songPositions: number[];
  rows: number;
  /** per pattern and voice, the block playing on the pattern's first tick (-1: none yet) */
  blockAtStart: number[][];
  /** per voice and tick, the semitones the player adds to the voice's typed notes */
  transposeAt: number[][];
  sources: TwSource[];
}

const SLOT_KEYS = [
  ['effTyp', 'eff'], ['effTyp2', 'eff2'], ['effTyp3', 'eff3'], ['effTyp4', 'eff4'], ['effTyp5', 'eff5'],
] as const;

function emptyCell(): TrackerCell {
  return { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
}

export function buildTwGrid(walk: TwWalk): TwGrid {
  const rows = walk.ticks;
  const voices = walk.channels;
  const dialect = walk.info.dialect;
  // instrument select: D0-DF in generation 1, C0-DF in generation 2
  const instrLo = twInstrLo(dialect);
  const grid: TrackerCell[][] = Array.from({ length: voices }, () => Array.from({ length: rows }, emptyCell));
  const used: number[][] = Array.from({ length: voices }, () => new Array<number>(rows).fill(0));
  const blockAt: number[][] = Array.from({ length: voices }, () => new Array<number>(rows).fill(-1));
  const transposeAt: number[][] = Array.from({ length: voices }, () => new Array<number>(rows).fill(0));
  const curTranspose = new Array<number>(voices).fill(0);
  const raw: Array<Omit<TwSource, 'pattern' | 'row'> & { tick: number }> = [];
  const pendingInstr: Array<{ offset: number; value: number; lo: number } | null> = new Array(voices).fill(null);
  const curBlock = new Array<number>(voices).fill(-1);
  // The walk emits one voice after another; the row sweep below needs tick order (stable: voice order within a tick).
  const ev = walk.events.map((e, i) => ({ e, i })).sort((a, b) => a.e.tick - b.e.tick || a.i - b.i).map((x) => x.e);
  let ei = 0;
  for (let t = 0; t < rows; t++) {
    for (; ei < ev.length && (ev[ei]?.tick ?? 0) <= t; ei++) {
      const e = ev[ei];
      if (!e) break;
      const ch = e.channel;
      curBlock[ch] = e.block;
      curTranspose[ch] = e.transpose;
      const cell = grid[ch]?.[e.tick];
      if (!cell) continue;
      const op = e.cmd.op;
      if (op < 0x80) {
        // the typed note: the transpose in force is reported by playTranspose, never added here
        cell.note = Math.min(96, TW_NOTE_BASE + op);
        raw.push({ tick: e.tick, channel: ch, kind: 'note', offset: e.cmd.offset, op, slot: -1, effTyp: 0, transpose: e.transpose, value: cell.note });
        const pi = pendingInstr[ch];
        if (pi) {
          cell.instrument = pi.value;
          raw.push({ tick: e.tick, channel: ch, kind: 'instrument', offset: pi.offset, op: pi.lo, slot: -1, effTyp: 0, transpose: 0, value: pi.value });
          pendingInstr[ch] = null;
        }
      } else if (op >= instrLo && op <= 0xdf && !walk.info.cmds?.get(op)) {
        pendingInstr[ch] = { offset: e.cmd.offset, value: op - instrLo + 1, lo: instrLo };
      } else if (walk.info.cmds?.get(op)?.instr) {
        pendingInstr[ch] = { offset: e.cmd.offset + 1, value: (e.cmd.args[0] ?? 0) + 1, lo: 0 };
      } else {
        const fx = twCommandEffect(e, dialect, walk.info.op87, walk.info.cmds);
        const slot = used[ch]?.[e.tick] ?? 0;
        if (fx && slot < EFFECT_SLOTS) {
          const c = cell as unknown as Record<string, number>;
          c[SLOT_KEYS[slot]![0]] = fx[0];
          c[SLOT_KEYS[slot]![1]] = fx[1];
          used[ch]![e.tick] = slot + 1;
          raw.push({ tick: e.tick, channel: ch, kind: 'effect', offset: e.cmd.offset, op, slot, effTyp: fx[0], transpose: 0, value: fx[1] });
        }
      }
    }
    for (let ch = 0; ch < voices; ch++) {
      blockAt[ch]![t] = curBlock[ch] ?? -1;
      transposeAt[ch]![t] = curTranspose[ch] ?? 0;
    }
  }
  const patterns: Pattern[] = [];
  const songPositions: number[] = [];
  const blockAtStart: number[][] = [];
  const sources: TwSource[] = [];
  for (let start = 0, p = 0; start < rows; start += TW_ROWS_PER_PATTERN, p++) {
    const len = Math.min(TW_ROWS_PER_PATTERN, rows - start);
    const chData: ChannelData[] = grid.map((cells, ch) => ({
      id: `channel-${ch}`, name: `Channel ${ch + 1}`,
      muted: false, solo: false, collapsed: false,
      volume: 100, pan: (ch === 0 || ch === 3) ? -50 : 50, instrumentId: null, color: null,
      rows: cells.slice(start, start + len),
    }));
    patterns.push({ id: `pattern-${p}`, name: `Pattern ${p}`, length: len, channels: chData });
    songPositions.push(p);
    blockAtStart.push(blockAt.map((bl) => bl[start] ?? -1));
    for (const r of raw) {
      if (r.tick >= start && r.tick < start + len) sources.push({ ...r, pattern: p, row: r.tick - start });
    }
  }
  return { patterns, songPositions, rows, blockAtStart, transposeAt, sources };
}
