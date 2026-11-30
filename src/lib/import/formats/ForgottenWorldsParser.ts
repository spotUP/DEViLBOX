/**
 * ForgottenWorldsParser.ts - Forgotten Worlds (.fw) Amiga game music, editable stream grid.
 *
 * Layout (third-party/nuade/players/forgottenworlds/forgottenworlds.c): "FWMP", three longs (pattern table,
 * instrument table, sample table; offsets from 0x10), then at 0x10 four words, one per voice, each the distance from
 * 0x10 to that voice's stream. A stream holds notes (byte < 0x80 + length byte), instrument/rest/call (0x84/0x86/0x88
 * + one argument byte) and end/loop/return (0x80/0x82/0x8A). Call n jumps to the stream at patterns + s16(patterns + 2n).
 *
 * Grid pattern 0 is the four voice streams, one row per byte; every called sub-pattern follows as its own grid
 * pattern (voice 1 channel). Playback is delegated to UADE.
 */
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { encodeForgottenWorldsCell, decodeForgottenWorldsCell } from '@/engine/uade/encoders/ForgottenWorldsEncoder';

const DATA_BASE = 0x10;
const NUM_CH = 4;
const CALL = 0x88;
const MAX_PATTERNS = 256;

function u16BE(b: Uint8Array, o: number): number { return o + 1 < b.length ? (b[o] << 8) | b[o + 1] : 0; }
function s16BE(b: Uint8Array, o: number): number { const v = u16BE(b, o); return v & 0x8000 ? v - 0x10000 : v; }
function u32BE(b: Uint8Array, o: number): number { return ((u16BE(b, o) << 16) | u16BE(b, o + 2)) >>> 0; }

export function isForgottenWorldsFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  const b = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return b.length >= DATA_BASE + 2 * NUM_CH && u32BE(b, 0) === 0x46574d50;
}

interface Stream { start: number; len: number; argAt: Set<number> }

/** Bytes of one stream: through its end/loop/return; a command's argument byte (and a note's length) is a row. */
function readStream(b: Uint8Array, start: number): Stream {
  const argAt = new Set<number>();
  let at = start;
  while (at >= 0 && at < b.length) {
    const c = b[at];
    if (c < 0x80 || c === 0x84 || c === 0x86 || c === CALL) { argAt.add(at + 1 - start); at += 2; continue; }
    at++;
    break; // 0x80 end, 0x82 loop, 0x8a return (or an unknown byte the player stalls on)
  }
  return { start, len: Math.max(0, Math.min(at, b.length) - start), argAt };
}

function streamCells(b: Uint8Array, s: Stream) {
  return Array.from({ length: s.len }, (_, i) => decodeForgottenWorldsCell(new Uint8Array([b[s.start + i]]), s.argAt.has(i) ? -1 : 0));
}

/** The voice streams and the called sub-patterns, found transitively, one per distinct stream start (grid order). */
function fwStreams(buf: Uint8Array) {
  const patternTable = DATA_BASE + u32BE(buf, 4);
  const voices = Array.from({ length: NUM_CH }, (_, v) => readStream(buf, DATA_BASE + u16BE(buf, DATA_BASE + 2 * v)));
  const subs: Stream[] = [];
  const calls = new Map<number, Set<number>>(); // sub-pattern start -> call numbers that reach it
  const queue = [...voices];
  for (let q = 0; q < queue.length && subs.length < MAX_PATTERNS; q++) {
    const s = queue[q];
    for (let i = 0; i < s.len; i++) {
      if (buf[s.start + i] !== CALL || s.argAt.has(i) || i + 1 >= s.len) continue;
      const n = (buf[s.start + i + 1] << 24) >> 24;
      const start = patternTable + s16BE(buf, patternTable + 2 * n);
      if (start < 0 || start >= buf.length) continue;
      if (calls.has(start)) { calls.get(start)!.add(n); continue; }
      calls.set(start, new Set([n]));
      const sub = readStream(buf, start);
      subs.push(sub);
      queue.push(sub);
    }
  }
  return { patternTable, voices, subs, calls };
}

/**
 * A note typed on a row that holds no note: the stream is copied to the end of the file with the note (the length of the
 * note before it) put in before the command that starts the row, or, past the stream's end, after 1-tick rests (0x86 0x01)
 * up to the row and before the closing byte. Its voice word or call-table entries point at the copy; the old bytes stay,
 * unreferenced.
 */
function insertForgottenWorldsNote(buf: Uint8Array, pattern: number, row: number, channel: number, cell: TrackerCell): Uint8Array | null {
  const { patternTable, voices, subs, calls } = fwStreams(buf);
  const s = pattern === 0 ? voices[channel] : channel === 0 ? subs[pattern - 1] : undefined;
  if (!s || s.len < 1 || s.argAt.has(s.len - 1)) return null; // a stream cut off by the file end has no closing byte
  // Inside the stream the note goes in before the command or note that starts the row; an argument row has no such place.
  const at = Math.min(row, s.len - 1);
  const gap = row - at;
  // shortcut: padding is 2-byte rests, so an odd gap past the end is refused; pad with a 1-byte command if one turns up.
  if (row < 0 || s.argAt.has(at) || gap % 2 !== 0) return null;
  const pitch = encodeForgottenWorldsCell({ ...cell, period: undefined }, new Uint8Array([0]))[0];
  if (decodeForgottenWorldsCell(new Uint8Array([pitch])).note !== cell.note) return null;
  let length = 6;
  for (let i = 0; i < at; i++) if (buf[s.start + i] < 0x80 && !s.argAt.has(i)) length = buf[s.start + i + 1];
  const body = [...buf.subarray(s.start, s.start + at)];
  for (let k = 0; k < gap; k += 2) body.push(0x86, 0x01);
  body.push(pitch, length, ...buf.subarray(s.start + at, s.start + s.len));
  const copy = buf.length;
  const out = new Uint8Array(copy + body.length);
  out.set(buf);
  out.set(body, copy);
  if (pattern === 0) {
    if (copy - DATA_BASE > 0xFFFF) return null;
    out[DATA_BASE + 2 * channel] = (copy - DATA_BASE) >> 8;
    out[DATA_BASE + 2 * channel + 1] = (copy - DATA_BASE) & 0xFF;
  } else {
    const rel = copy - patternTable;
    if (rel > 0x7FFF) return null;
    for (const n of calls.get(s.start) ?? []) { out[patternTable + 2 * n] = (rel >> 8) & 0xFF; out[patternTable + 2 * n + 1] = rel & 0xFF; }
  }
  return out;
}

export function parseForgottenWorldsFile(buffer: ArrayBuffer, filename: string): TrackerSong {
  const buf = new Uint8Array(buffer);
  if (!isForgottenWorldsFormat(buf)) throw new Error('Not a Forgotten Worlds module');
  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName.replace(/\.fw$/i, '') || baseName;
  const { voices, subs } = fwStreams(buf);

  const empty = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
  const grid: Stream[][] = [voices, ...subs.map((s) => [s, ...Array.from({ length: NUM_CH - 1 }, () => ({ start: -1, len: 0, argAt: new Set<number>() }))])];
  const maxRows = Math.max(1, ...grid.flat().map((s) => s.len));

  const patterns: Pattern[] = grid.map((row, k) => {
    const len = Math.max(1, ...row.map((s) => s.len));
    return {
      id: `pattern-${k}`,
      name: k === 0 ? 'Voices' : `Pattern ${k - 1}`,
      length: len,
      channels: row.map((s, c) => {
        const cells = streamCells(buf, s);
        return {
          id: `channel-${c}`, name: `Voice ${c + 1}`, muted: false, solo: false, collapsed: false, volume: 100, pan: 0,
          instrumentId: null, color: null,
          rows: Array.from({ length: len }, (_, r) => cells[r] ?? empty),
        };
      }),
      importMetadata: {
        sourceFormat: 'MOD' as const, sourceFile: filename, importedAt: new Date().toISOString(),
        originalChannelCount: NUM_CH, originalPatternCount: grid.length, originalInstrumentCount: 0,
      },
    };
  });

  const instruments: InstrumentConfig[] = [{
    id: 1, name: '', type: 'synth' as const, synthType: 'Synth' as const, effects: [], volume: 0, pan: 0,
  } as InstrumentConfig];

  return {
    name: `${moduleName} [Forgotten Worlds]`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions: patterns.map((_, k) => k),
    songLength: patterns.length,
    restartPosition: 0,
    numChannels: NUM_CH,
    initialSpeed: 6,
    initialBPM: 125,
    linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    uadePatternLayout: {
      formatId: 'forgottenWorlds',
      patternDataFileOffset: 0,
      bytesPerCell: 1,
      rowsPerPattern: maxRows,
      numChannels: NUM_CH,
      numPatterns: grid.length,
      moduleSize: buffer.byteLength,
      encodeCell: encodeForgottenWorldsCell,
      encodeOverStored: true,
      decodeCell: (b) => decodeForgottenWorldsCell(b, 0),
      getCellFileOffset: (p, r, c) => {
        const s = grid[p]?.[c];
        return s && r >= 0 && r < s.len ? s.start + r : -1;
      },
      propagateSharedCells: true,
      insertNote: insertForgottenWorldsNote,
    } satisfies UADEPatternLayout,
  };
}
