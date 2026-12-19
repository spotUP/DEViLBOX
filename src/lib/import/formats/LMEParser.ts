/**
 * LMEParser.ts — Leggless Music Editor (LME) Amiga format native parser
 *
 * LME is an Amiga tracker created by Leggless. Files are typically named
 * with a "LME." prefix (e.g. LME.songname) or a ".lme" extension.
 *
 * Detection (from UADE LMEv3.asm Check2 routine):
 *   bytes[0..2]  = "LME" (0x4C, 0x4D, 0x45)
 *   bytes[3]     = any (format version byte, typically 1, 2, or 3)
 *   u32BE at offset 36 (bytes[36..39]) must be 0
 *
 *   In the 68k Check2 code: D1 is loaded with the first 4 bytes, then
 *   clr.b D1 clears the lowest byte (index 3), then compared against
 *   #'LME'<<8 = 0x4C4D4500. The separate tst.l 9*4(A0) checks offset 36.
 *
 * Single-file format: all player and music data in one file.
 * 4 channels (standard Amiga Paula).
 * The grid is the nuade player's walk (third-party/nuade/players/legglessmusiceditor): one timeline per voice, one row per
 * gcd of the event durations in ticks, cut into 64-row patterns; the note word is the editable cell.
 *
 * Reference: third-party/uade-3.05/amigasrc/players/wanted_team/LME/src/LMEv3.asm
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { encodeLMECell, decodeLMECell } from '@/engine/uade/encoders/LMEEncoder';
import { AMIGA_RATE_AT_C2, createSamplerInstrument } from './AmigaUtils';
import { songNameFromFilename } from '@/lib/import/songNameFromFilename';

// ── Binary helpers ─────────────────────────────────────────────────────────

function u32BE(buf: Uint8Array, off: number): number {
  return (
    ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0
  );
}

// ── Format detection ───────────────────────────────────────────────────────

/**
 * Return true if the buffer is a Leggless Music Editor (LME) format module.
 *
 * Checks:
 *   1. bytes[0..2] == "LME" (0x4C, 0x4D, 0x45)
 *   2. u32BE at offset 36 == 0
 *
 * Detection logic mirrors UADE's LMEv3.asm Check2 routine.
 * bytes[3] (format version) is intentionally not checked.
 */
export function isLMEFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  const buf = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (buf.length < 40) return false;

  return (
    buf[0] === 0x4C && // 'L'
    buf[1] === 0x4D && // 'M'
    buf[2] === 0x45 && // 'E'
    u32BE(buf, 36) === 0
  );
}

// ── Main parser ────────────────────────────────────────────────────────────

const NUM_CH = 4;
const TABLE_BASE = 0x28;
const MAX_EVENTS = 200000;

function u16BE(buf: Uint8Array, off: number): number {
  return (buf[off] << 8) | buf[off + 1];
}

/**
 * One event stream: `notes[e]` is the file offset of event e's note word, or -1 (stop event: no note);
 * `durations[e]` its length in player ticks (lme_tick counts it down; 0 wraps the 16-bit counter).
 */
interface Stream { notes: number[]; durations: number[] }

/** Walk one pattern's events (lme_read_event); null when it runs out of the file. */
function readStream(buf: Uint8Array, start: number, budget: { left: number }): Stream | null {
  const notes: number[] = [];
  const durations: number[] = [];
  let pos = start;
  for (let first = true; ; first = false) {
    if (pos + 2 > buf.length || budget.left-- <= 0) return null;
    const flags = u16BE(buf, pos);
    pos += 2;
    if ((flags & 0x8000) && !first) return { notes, durations };
    if (pos + 2 > buf.length) return null;
    if (flags & 0x01) { durations.push(u16BE(buf, pos) || 0x10000); pos += 2; notes.push(-1); continue; }
    if (flags & 0x02) pos += 2;
    if (flags & 0x10) {
      if (pos + 4 > buf.length) return null;
      const count = u16BE(buf, pos);
      if (count < 2 || count > 8) return null;
      pos += 4 + (count - 1) * 2;
    }
    if (flags & 0x04) pos += 6;
    if (pos + 4 > buf.length) return null;
    durations.push(u16BE(buf, pos) || 0x10000);
    pos += 2;
    notes.push(pos);
    pos += 2;
  }
}

/**
 * Parse a Leggless Music Editor (LME) module file into a TrackerSong with an editable event grid.
 *
 * @param buffer   Raw file bytes (ArrayBuffer)
 * @param filename Original filename (used to derive the module name)
 */
/** Bytes of an instrument record. */
const INSTRUMENT_SIZE = 0x3a;
/** The wave type of an instrument that plays a sample; the others play synthetic waves. */
const WAVE_SAMPLE = 0;

/**
 * The sample of every instrument record (third-party/nuade/players/legglessmusiceditor). The records end where the first
 * position list starts. Null for a record that plays a synthetic wave, or a sample outside the file.
 */
function readLMESamples(buf: Uint8Array): Array<{ pcm: Uint8Array; loopStart: number; loopEnd: number; volume: number } | null> {
  const records = u32BE(buf, TABLE_BASE);
  const sampleBase = TABLE_BASE + u32BE(buf, TABLE_BASE + 12);
  const lists = Array.from({ length: ((records >> 4) - 1) * 4 }, (_, i) => u32BE(buf, TABLE_BASE + 16 + 4 * i));
  const count = Math.max(0, Math.floor((Math.min(u32BE(buf, TABLE_BASE + 4), ...lists) - records) / INSTRUMENT_SIZE));
  return Array.from({ length: count }, (_, i) => {
    const at = TABLE_BASE + records + i * INSTRUMENT_SIZE;
    if (at + INSTRUMENT_SIZE > buf.length || u16BE(buf, at + 0x26) !== WAVE_SAMPLE) return null;
    const offset = u32BE(buf, at) & ~1;
    const bytes = u16BE(buf, at + 4) * 2;
    const start = sampleBase + offset;
    if (bytes === 0 || start + bytes > buf.length) return null;
    const loopStart = (u32BE(buf, at + 8) & ~1) - offset;
    const loopBytes = u16BE(buf, at + 12) * 2;
    const loops = loopBytes > 2 && loopStart >= 0 && loopStart + loopBytes <= bytes;
    return {
      pcm: buf.slice(start, start + bytes), volume: u16BE(buf, at + 6),
      loopStart: loops ? loopStart : 0, loopEnd: loops ? loopStart + loopBytes : 0,
    };
  });
}

export function parseLMEFile(buffer: ArrayBuffer, filename: string): TrackerSong {
  const buf = new Uint8Array(buffer);

  if (!isLMEFormat(buf)) {
    throw new Error('Not a Leggless Music Editor (LME) module');
  }

  const moduleName = songNameFromFilename(filename);

  // Header tables (lme_module_parse).
  const patternsAt = u32BE(buf, TABLE_BASE + 4);
  const dataAt = u32BE(buf, TABLE_BASE + 8);
  const patternTable = TABLE_BASE + patternsAt;
  const patternData = TABLE_BASE + dataAt;
  const patternCount = Math.min(0x2000, Math.floor((dataAt - patternsAt) / 4));

  // Each voice walks its own position list (legglessmusiceditor.c next_event / fetch_pattern): an event holds the voice
  // for its duration in 50 Hz ticks, a voice at its list end starts the list again, and the song ends once all four
  // have reached their end (list_ended). So the grid is one timeline per voice, the shorter ones repeated up to the
  // longest, one row per gcd of the durations, cut into 64-row patterns. Subsong 0 is the one UADE plays.
  type Event = { at: number; ticks: number; transpose: number };
  const cache = new Map<number, Stream>();
  const budget = { left: MAX_EVENTS };
  const voiceEvents: Event[][] = [];
  for (let voice = 0; voice < NUM_CH; voice++) {
    const events: Event[] = [];
    let lp = TABLE_BASE + u32BE(buf, TABLE_BASE + 16 + 4 * voice);
    for (;;) {
      if (lp + 2 > buf.length) break;
      let word = u16BE(buf, lp);
      lp += 2;
      if (word === 0xFFFF) break;
      let transpose = 0;
      if (word & 0x8000) {
        if (lp + 2 > buf.length) break;
        transpose = (u16BE(buf, lp) << 16) >> 16;
        lp += 2;
        word &= 0x7FFF;
      }
      if (word >= patternCount) break;
      const start = patternData + u32BE(buf, patternTable + 4 * word);
      const s = cache.get(start) ?? readStream(buf, start, budget);
      if (!s) break;
      cache.set(start, s);
      s.notes.forEach((at, e) => events.push({ at, ticks: s.durations[e], transpose }));
    }
    voiceEvents.push(events);
  }
  if (voiceEvents.every((e) => e.length === 0)) throw new Error('LME: no readable patterns');

  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const rowTicks = voiceEvents.flat().reduce((g, e) => gcd(g, e.ticks), 0) || 1;
  let speed = Math.min(rowTicks, 31); // a speed above $1F is a BPM: the largest row speed under it that divides
  while (rowTicks % speed) speed--;
  const rowsOf = (ticks: number) => ticks / speed;
  const voiceRowCount = voiceEvents.map((ev) => ev.reduce((n, e) => n + rowsOf(e.ticks), 0));
  const totalRows = Math.max(1, ...voiceRowCount);
  const ROWS = 64;
  const numPatterns = Math.ceil(totalRows / ROWS);
  const empty = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
  const cellAt: number[][][] = Array.from({ length: numPatterns }, () => Array.from({ length: NUM_CH }, () => [] as number[]));
  const patterns: Pattern[] = Array.from({ length: numPatterns }, (_, k) => {
    const len = Math.min(ROWS, totalRows - k * ROWS);
    return {
      id: `pattern-${k}`,
      name: `Pattern ${k}`,
      length: len,
      channels: Array.from({ length: NUM_CH }, (_, c) => ({
        id: `channel-${c}`, name: `Voice ${c + 1}`, muted: false, solo: false, collapsed: false, volume: 100,
        pan: (c === 0 || c === 3) ? -50 : 50, instrumentId: null, color: null,
        rows: Array.from({ length: len }, () => ({ ...empty })),
      })),
      importMetadata: {
        sourceFormat: 'MOD' as const, sourceFile: filename, importedAt: new Date().toISOString(),
        originalChannelCount: NUM_CH, originalPatternCount: numPatterns, originalInstrumentCount: 0,
      },
    };
  });
  voiceEvents.forEach((events, c) => {
    if (events.length === 0) return;
    for (let row = 0, e = 0; row < totalRows; e = (e + 1) % events.length) {
      const ev = events[e];
      const p = Math.floor(row / ROWS), r = row % ROWS;
      if (ev.at >= 0) {
        patterns[p].channels[c].rows[r] = decodeLMECell(buf.subarray(ev.at, ev.at + 2), ev.transpose);
        cellAt[p][c][r] = ev.at;
      }
      row += rowsOf(ev.ticks);
    }
  });

  // A number whose record holds no sample keeps an empty slot.
  const found = readLMESamples(buf);
  const instruments: InstrumentConfig[] = Array.from({ length: Math.max(1, found.length) }, (_, i) => {
    const s = found[i];
    if (s) return createSamplerInstrument(i + 1, '', s.pcm, Math.min(64, s.volume), AMIGA_RATE_AT_C2, s.loopStart, s.loopEnd);
    return { id: i + 1, name: '', type: 'synth', synthType: 'Synth', effects: [], volume: 0, pan: 0 } as InstrumentConfig;
  });

  return {
    name: `${moduleName} [LME]`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions: patterns.map((_, k) => k),
    songLength: patterns.length,
    restartPosition: 0,
    numChannels: NUM_CH,
    initialSpeed: speed,
    initialBPM: 125,
    // The LME player steps on its own interrupt (CIA-A Timer A stays 0): follow the playhead on player ticks.
    uadePlayerTickGrid: true,
    linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    uadePatternLayout: {
      formatId: 'lme',
      patternDataFileOffset: 0,
      bytesPerCell: 2,
      rowsPerPattern: ROWS,
      numChannels: NUM_CH,
      numPatterns,
      moduleSize: buffer.byteLength,
      encodeCell: encodeLMECell,
      encodeOverStored: true,
      decodeCell: (b) => decodeLMECell(b, 0),
      getCellFileOffset: (p, r, c) => cellAt[p]?.[c]?.[r] ?? -1,
      propagateSharedCells: true,
    } satisfies UADEPatternLayout,
  };
}
