/**
 * ForgottenWorldsParser.ts - Forgotten Worlds (.fw) Amiga game music, editable stream grid.
 *
 * Layout (third-party/nuade/players/forgottenworlds/forgottenworlds.c): "FWMP", three longs (pattern table,
 * instrument table, sample table; offsets from 0x10), then at 0x10 four words, one per voice, each the distance from
 * 0x10 to that voice's stream. A stream holds notes (byte < 0x80 + length byte), instrument/rest/call (0x84/0x86/0x88
 * + one argument byte) and end/loop/return (0x80/0x82/0x8A). Call n jumps to the stream at patterns + s16(patterns + 2n).
 *
 * Grid: each voice is walked as the replayer plays it (calls inlined, one pass up to its end or loop byte) onto one
 * shared tick line; the replayer reads a note or rest and waits its length byte in ticks (0 = 256) at 50 Hz. One row =
 * the gcd of every note start tick, so each note sits on its own row; the line is cut into 64-row patterns. A note cell
 * is the note's pitch byte (getCellFileOffset), so a sub-pattern called twice shows the same byte twice.
 */
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { encodeForgottenWorldsCell, decodeForgottenWorldsCell, FORGOTTEN_WORLDS_PERIODS } from '@/engine/uade/encoders/ForgottenWorldsEncoder';
import { AMIGA_RATE_AT_C2, createSamplerInstrument } from './AmigaUtils';

const DATA_BASE = 0x10;
const NUM_CH = 4;
const CALL = 0x88;
const MAX_PATTERNS = 256;
const ROWS_PER_PATTERN = 64;
const MAX_STEPS = 1 << 20; // walk guard: the original loops for ever on a broken stream
const TICK_HZ = 709379 / 14187; // FW_TIMEBASE_HZ / FW_TICK_LENGTH (third-party/nuade/include/nuade/players/forgottenworlds.h)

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

/** One note or rest as the replayer reads it: `at` is its first byte, `stream` the start of the stream it sits in. */
interface FwEvent { tick: number; dur: number; at: number; stream: number; note: boolean }
interface FwVoiceWalk { events: FwEvent[]; end: number; closeAt: number }

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** A voice as forgottenworlds.c step_command plays it: one pass from its start to its end/loop byte or a stall. */
function walkVoice(buf: Uint8Array, patternTable: number, start: number): FwVoiceWalk {
  const events: FwEvent[] = [];
  let pos = start, stream = start, tick = 0, closeAt = -1, hasInstrument = false;
  let returnTo = -1, returnStream = start;
  for (let steps = 0; steps < MAX_STEPS && pos >= 0 && pos < buf.length; steps++) {
    const c = buf[pos];
    if (c < 0x80) {
      if (!hasInstrument || c >= FORGOTTEN_WORLDS_PERIODS.length || pos + 1 >= buf.length) break; // the replayer stalls
      const dur = buf[pos + 1] || 256; // uint8 ticks: 0 counts down through 255
      events.push({ tick, dur, at: pos, stream, note: true });
      tick += dur; pos += 2;
    } else if (c === 0x84) { hasInstrument = true; pos += 2; }
    else if (c === 0x86) {
      const dur = buf[pos + 1] || 256;
      events.push({ tick, dur, at: pos, stream, note: false });
      tick += dur; pos += 2;
    } else if (c === CALL) {
      returnTo = pos + 2; returnStream = stream;
      pos = stream = patternTable + s16BE(buf, patternTable + 2 * ((buf[pos + 1] << 24) >> 24));
    } else if (c === 0x8A) {
      if (returnTo < 0) break;
      pos = returnTo; stream = returnStream;
    } else {
      if ((c === 0x80 || c === 0x82) && stream === start) closeAt = pos;
      break;
    }
  }
  return { events, end: tick, closeAt };
}

function fwTimeline(buf: Uint8Array) {
  const { patternTable, voices, calls } = fwStreams(buf);
  const walks = voices.map((v) => walkVoice(buf, patternTable, v.start));
  // Row = the closest two note starts of one voice (each row then holds at most one note), or the gcd of all note starts
  // when that is coarser; a note between rows sits on the row before with EDx = its tick delay (Richard Joseph rule).
  let minGap = Infinity, all = 0;
  for (const w of walks) {
    const starts = w.events.filter((e) => e.note).map((e) => e.tick);
    starts.forEach((t, i) => { all = gcd(all, t); if (i) minGap = Math.min(minGap, t - starts[i - 1]); });
  }
  const unit = Math.max(1, all, Number.isFinite(minGap) ? minGap : 0);
  const totalRows = Math.max(1, ...walks.map((w) => Math.ceil(w.end / unit)));
  const rowDelay = walks.map(() => new Uint8Array(totalRows));
  const rowOffset = walks.map((w, c) => {
    const map = new Int32Array(totalRows).fill(-1);
    for (const e of w.events) if (e.note) { map[Math.floor(e.tick / unit)] = e.at; rowDelay[c][Math.floor(e.tick / unit)] = e.tick % unit; }
    return map;
  });
  return { patternTable, voices, calls, walks, unit, totalRows, rowOffset, rowDelay };
}

/** Points the voice word, or every call-table entry that reaches `stream`, at `copy`; false when out of reach. */
function repoint(out: Uint8Array, voiceStarts: number[], channel: number, stream: number, copy: number, patternTable: number, calls: Map<number, Set<number>>): boolean {
  if (stream === voiceStarts[channel]) {
    if (copy - DATA_BASE > 0xFFFF) return false;
    out[DATA_BASE + 2 * channel] = (copy - DATA_BASE) >> 8;
    out[DATA_BASE + 2 * channel + 1] = (copy - DATA_BASE) & 0xFF;
    return true;
  }
  const rel = copy - patternTable;
  const nums = calls.get(stream);
  if (rel > 0x7FFF || !nums?.size) return false;
  for (const n of nums) { out[patternTable + 2 * n] = (rel >> 8) & 0xFF; out[patternTable + 2 * n + 1] = rel & 0xFF; }
  return true;
}

/**
 * A note typed on a row that holds no note. Inside a note or rest it splits that event: the event keeps the ticks up to
 * the row and the new note gets the rest of its length, so every later event keeps its tick. Past the voice's end the
 * note follows rests up to the row, before the closing byte, with one row's length. The stream that holds the change is
 * copied to the end of the file and its voice word or call-table entries point at the copy; the old bytes stay,
 * unreferenced. A sub-pattern called from several places changes at every call, as its notes do.
 */
function insertForgottenWorldsNote(buf: Uint8Array, pattern: number, row: number, channel: number, cell: TrackerCell): Uint8Array | null {
  if (row < 0 || row >= ROWS_PER_PATTERN || channel < 0 || channel >= NUM_CH) return null;
  const { patternTable, voices, calls, walks, unit } = fwTimeline(buf);
  const pitch = encodeForgottenWorldsCell({ ...cell, period: undefined }, new Uint8Array([0]))[0];
  if (decodeForgottenWorldsCell(new Uint8Array([pitch])).note !== cell.note) return null;
  const tick = (pattern * ROWS_PER_PATTERN + row) * unit;
  const w = walks[channel];
  const ev = w.events.find((e) => e.tick < tick && tick < e.tick + e.dur);
  let stream: number, cut: number, skip: number, body: number[];
  if (ev) {
    const k = tick - ev.tick, rest = ev.dur - k;
    if (k > 255) return null; // shortcut: a split more than 255 ticks into an event is refused; chain rests if a song needs it
    stream = ev.stream; cut = ev.at; skip = 2;
    body = [buf[ev.at], k, pitch, rest & 0xFF];
  } else if (tick >= w.end && w.closeAt >= 0 && w.events.some((e) => e.note)) {
    stream = voices[channel].start; cut = w.closeAt; skip = 0; body = [];
    for (let gap = tick - w.end; gap > 0; gap -= Math.min(gap, 255)) body.push(0x86, Math.min(gap, 255));
    body.push(pitch, unit & 0xFF);
  } else return null;
  const s = voices.find((v) => v.start === stream) ?? fwStreams(buf).subs.find((v) => v.start === stream);
  if (!s || cut < s.start || cut >= s.start + s.len) return null;
  const copyBody = [...buf.subarray(s.start, cut), ...body, ...buf.subarray(cut + skip, s.start + s.len)];
  const copy = buf.length;
  const out = new Uint8Array(copy + copyBody.length);
  out.set(buf);
  out.set(copyBody, copy);
  return repoint(out, voices.map((v) => v.start), channel, stream, copy, patternTable, calls) ? out : null;
}

/**
 * The sample of every instrument number, as the player reads it (third-party/nuade/players/forgottenworlds): the number
 * selects an envelope record of eight bytes whose first byte is the low byte of the sample record's offset, the high byte
 * being that of the envelope's own offset. Null where the record holds no sample.
 */
function readForgottenWorldsSamples(buf: Uint8Array): Array<{ pcm: Uint8Array; loopStart: number; loopEnd: number } | null> {
  const envelopes = DATA_BASE + u32BE(buf, 8);
  const samples = DATA_BASE + u32BE(buf, 12);
  const count = Math.max(0, Math.min(128, (samples - envelopes) >> 3)); // the instrument command holds seven bits
  return Array.from({ length: count }, (_, n) => {
    const offset = ((((n * 8) & ~0xff) | (buf[envelopes + n * 8] ?? 0)) << 16) >> 16;
    const start = samples + s16BE(buf, samples + offset);
    const words = u16BE(buf, samples + offset + 2);
    const loop = s16BE(buf, samples + offset + 4); // from the sample's start
    const loopWords = u16BE(buf, samples + offset + 6);
    if (words === 0 || start < 0 || start >= buf.length) return null;
    const bytes = Math.min(words * 2, buf.length - start);
    // A loop of one word is the player's "no loop". A loop may end after the part that plays first.
    if (loopWords <= 1 || loop < 0 || loop > bytes) return { pcm: buf.slice(start, start + bytes), loopStart: 0, loopEnd: 0 };
    const loopEnd = Math.min(loop + loopWords * 2, buf.length - start);
    return { pcm: buf.slice(start, start + Math.max(bytes, loopEnd)), loopStart: loop, loopEnd };
  });
}

export function parseForgottenWorldsFile(buffer: ArrayBuffer, filename: string): TrackerSong {
  const buf = new Uint8Array(buffer);
  if (!isForgottenWorldsFormat(buf)) throw new Error('Not a Forgotten Worlds module');
  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName.replace(/\.fw$/i, '') || baseName;
  const { unit, totalRows, rowOffset, rowDelay } = fwTimeline(buf);
  const empty = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
  const numPatterns = Math.ceil(totalRows / ROWS_PER_PATTERN);

  const patterns: Pattern[] = Array.from({ length: numPatterns }, (_, k) => {
    const first = k * ROWS_PER_PATTERN;
    const len = Math.min(ROWS_PER_PATTERN, totalRows - first);
    return {
      id: `pattern-${k}`,
      name: `Pattern ${k}`,
      length: len,
      channels: rowOffset.map((map, c) => ({
        id: `channel-${c}`, name: `Voice ${c + 1}`, muted: false, solo: false, collapsed: false, volume: 100, pan: 0,
        instrumentId: null, color: null,
        rows: Array.from({ length: len }, (_, r) => {
          const at = map[first + r];
          if (at < 0) return { ...empty };
          const cell = decodeForgottenWorldsCell(buf.subarray(at, at + 1), 0);
          const delay = rowDelay[c][first + r];
          return delay ? { ...cell, effTyp2: 0x0e, eff2: 0xd0 | Math.min(delay, 15) } : cell;
        }),
      })),
      importMetadata: {
        sourceFormat: 'MOD' as const, sourceFile: filename, importedAt: new Date().toISOString(),
        originalChannelCount: NUM_CH, originalPatternCount: numPatterns, originalInstrumentCount: 0,
      },
    };
  });

  // A number whose record holds no sample keeps an empty slot.
  const found = readForgottenWorldsSamples(buf);
  const instruments: InstrumentConfig[] = Array.from({ length: Math.max(1, found.length) }, (_, i) => {
    const s = found[i];
    if (s) return createSamplerInstrument(i + 1, '', s.pcm, 64, AMIGA_RATE_AT_C2, s.loopStart, s.loopEnd);
    return { id: i + 1, name: '', type: 'synth', synthType: 'Synth', effects: [], volume: 0, pan: 0 } as InstrumentConfig;
  });

  return {
    name: `${moduleName} [Forgotten Worlds]`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions: patterns.map((_, k) => k),
    songLength: patterns.length,
    restartPosition: 0,
    numChannels: NUM_CH,
    initialSpeed: unit,
    initialBPM: Math.round(2.5 * TICK_HZ),
    linearPeriods: false,
    // The player runs on its own interrupt (CIA-A Timer B); Timer A stays 0, so the playhead follows the player's ticks.
    uadePlayerTickGrid: true,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    uadePatternLayout: {
      formatId: 'forgottenWorlds',
      patternDataFileOffset: 0,
      bytesPerCell: 1,
      rowsPerPattern: ROWS_PER_PATTERN,
      numChannels: NUM_CH,
      numPatterns,
      moduleSize: buffer.byteLength,
      encodeCell: encodeForgottenWorldsCell,
      encodeOverStored: true,
      decodeCell: (b) => decodeForgottenWorldsCell(b, 0),
      getCellFileOffset: (p, r, c) => (r >= 0 && r < ROWS_PER_PATTERN ? rowOffset[c]?.[p * ROWS_PER_PATTERN + r] ?? -1 : -1),
      propagateSharedCells: true,
      insertNote: insertForgottenWorldsNote,
    } satisfies UADEPatternLayout,
  };
}
