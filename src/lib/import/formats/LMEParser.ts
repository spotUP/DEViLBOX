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
import { encodeLMECell, playedLMENote, storeLMENote, decodeLMECell } from '@/engine/uade/encoders/LMEEncoder';
import { AMIGA_RATE_AT_C2, createSamplerInstrument } from './AmigaUtils';
import { songNameFromFilename } from '@/lib/import/songNameFromFilename';
import type { InstrumentParameterGroup } from './instrumentParameters';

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
 * `durations[e]` its length in player ticks (lme_tick counts it down; 0 wraps the 16-bit counter); `instruments[e]` the
 * number of the instrument event e selects, or 0 when it has no instrument word (the voice keeps the one it has);
 * `flags[e]` the file offset of its flags word (the instrument word, when there is one, comes right after it).
 */
interface Stream { notes: number[]; durations: number[]; instruments: number[]; flags: number[] }

const FLAG_INSTRUMENT = 0x02;

/** Walk one pattern's events (lme_read_event); null when it runs out of the file. */
function readStream(buf: Uint8Array, start: number, budget: { left: number }): Stream | null {
  const notes: number[] = [];
  const durations: number[] = [];
  const instruments: number[] = [];
  const flagsAt: number[] = [];
  let pos = start;
  for (let first = true; ; first = false) {
    if (pos + 2 > buf.length || budget.left-- <= 0) return null;
    const flags = u16BE(buf, pos);
    pos += 2;
    if ((flags & 0x8000) && !first) return { notes, durations, instruments, flags: flagsAt };
    if (pos + 2 > buf.length) return null;
    flagsAt.push(pos - 2);
    if (flags & 0x01) { durations.push(u16BE(buf, pos) || 0x10000); pos += 2; notes.push(-1); instruments.push(0); continue; }
    const instrument = flags & FLAG_INSTRUMENT ? u16BE(buf, pos) + 1 : 0;
    if (flags & FLAG_INSTRUMENT) pos += 2;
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
    instruments.push(instrument);
    notes.push(pos);
    pos += 2;
  }
}

/**
 * The module with the event at `flagsAt` given an instrument word (`instrument` 1-based) or, for 0, rid of the one it has.
 * What follows moves by 2 bytes, and so does every offset past it: the longs of the header and subsong table (counted from
 * TABLE_BASE; the instrument records start where they end) and the pattern table (counted from the pattern data).
 */
function resizeEvent(module: Uint8Array, flagsAt: number, instrument: number): Uint8Array {
  const at = flagsAt + 2;
  const word = instrument ? [(instrument - 1) >> 8, (instrument - 1) & 0xff] : [];
  const rest = module.subarray(instrument ? at : at + 2);
  const out = new Uint8Array(at + word.length + rest.length);
  out.set(module.subarray(0, at)); out.set(word, at); out.set(rest, at + word.length);
  out[flagsAt + 1] ^= FLAG_INSTRUMENT;
  const delta = out.length - module.length;
  const view = new DataView(out.buffer);
  const patternTable = TABLE_BASE + u32BE(module, TABLE_BASE + 4);
  const patternData = TABLE_BASE + u32BE(module, TABLE_BASE + 8);
  const shift = (from: number, end: number, base: number) => {
    for (let o = from; o + 4 <= end; o += 4) if (base + view.getUint32(o) >= at) view.setUint32(o, view.getUint32(o) + delta);
  };
  shift(TABLE_BASE, TABLE_BASE + u32BE(module, TABLE_BASE), TABLE_BASE);
  shift(patternTable, patternData, patternData);
  return out;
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
const WAVE_NAMES: Record<number, string> = { 1: 'Pulse, growing first', 2: 'Pulse, shrinking first' };
const PHASE_NAMES: Record<number, string> = { 0: 'None', 1: 'Attack', 2: 'Hold', 3: 'Decay', 4: 'Finished' };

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

/**
 * The parameters of one instrument (0-based), read as the player reads them (lme_module.c). The values are the file's:
 * steps and delays count 50 Hz ticks. Null when the file is no LME module or has no such instrument.
 */
export function readLMEInstrument(buf: Uint8Array, index: number): InstrumentParameterGroup[] | null {
  if (!isLMEFormat(buf) || index < 0 || index >= readLMESamples(buf).length) return null;
  const at = TABLE_BASE + u32BE(buf, TABLE_BASE) + index * INSTRUMENT_SIZE;
  if (at + INSTRUMENT_SIZE > buf.length) return null;
  const u16 = (o: number) => u16BE(buf, at + o);
  const s16 = (o: number) => (u16(o) << 16) >> 16;
  const s8 = (o: number) => (buf[at + o] << 24) >> 24;
  const wave = u16(0x26);
  const sound: InstrumentParameterGroup = wave === WAVE_SAMPLE
    ? { label: 'Sample', rows: [['Sample offset', u32BE(buf, at)], ['Length in bytes', u16(4) * 2], ['Loop offset', u32BE(buf, at + 8)], ['Loop length in bytes', u16(0xc) * 2]] }
    : { label: 'Wave', rows: [
      ['Wave type', WAVE_NAMES[wave] ?? `Unknown type ${wave}`], ['Wave length in bytes', u16(4) * 2],
      ['Pulse width', s16(0x28)], ['Growth per tick', s16(0x2a)], ['Maximum width', s16(0x2c)],
      ['Shrink per tick', s16(0x2e)], ['Minimum width', s16(0x30)], ['First level', s8(0x33)], ['Second level', s8(0x35)],
    ] };
  return [
    sound,
    { label: 'Volume envelope', rows: [
      ['Volume', s16(6)], ['Start phase', PHASE_NAMES[u16(0x1a)] ?? `Unknown phase ${u16(0x1a)}`], ['Attack per tick', s16(0x1c)], ['Attack maximum', s16(0x1e)],
      ['Hold', s16(0x20)], ['Decay per tick', s16(0x22)], ['Decay minimum', s16(0x24)],
    ] },
    { label: 'Vibrato', rows: [
      ['Start offset', s16(0xe)], ['Step per tick', s16(0x10)], ['Start direction', u16(0x12) ? 'Down' : 'Up'],
      ['Maximum', s16(0x14)], ['Minimum', s16(0x16)], ['Delay', s16(0x18)],
    ] },
    { label: 'Retrigger', rows: [['First after', s16(0x36)], ['Repeat every', s16(0x38)]] },
  ];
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
  type Event = { at: number; ticks: number; transpose: number; instrument: number; flagsAt: number };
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
      s.notes.forEach((at, e) => events.push({ at, ticks: s.durations[e], transpose, instrument: s.instruments[e], flagsAt: s.flags[e] }));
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
  const eventAt: Event[][][] = Array.from({ length: numPatterns }, () => Array.from({ length: NUM_CH }, () => [] as Event[]));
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
        patterns[p].channels[c].rows[r] = { ...decodeLMECell(buf.subarray(ev.at, ev.at + 2), ev.transpose), instrument: ev.instrument };
        eventAt[p][c][r] = ev;
      }
      row += rowsOf(ev.ticks);
    }
  });

  // A record that plays a synthetic wave has no sample: the player makes its sound every tick.
  const found = readLMESamples(buf);
  const noInstrument = `the module has only ${found.length} instruments`;
  const instruments: InstrumentConfig[] = Array.from({ length: Math.max(1, found.length) }, (_, i) => {
    const s = found[i];
    if (s) return createSamplerInstrument(i + 1, '', s.pcm, Math.min(64, s.volume), AMIGA_RATE_AT_C2, s.loopStart, s.loopEnd);
    return { id: i + 1, name: '', type: 'synth', synthType: 'LMESynth', effects: [], volume: 0, pan: 0 } as InstrumentConfig;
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
      getCellFileOffset: (p, r, c) => eventAt[p]?.[c]?.[r]?.at ?? -1,
      propagateSharedCells: true,
      // One event can play under several position transpositions: each showing has its own note for the one stored word.
      storeNote: (p, r, c, note) => storeLMENote(note, eventAt[p]?.[c]?.[r]?.transpose ?? 0),
      playedNote: (p, r, c, stored) => playedLMENote(stored, eventAt[p]?.[c]?.[r]?.transpose ?? 0),
      // The instrument word of an event that has one is written in place; growCell puts one in or takes it out.
      effectPatches: (p, r, c, cell) => {
        const ev = eventAt[p]?.[c]?.[r];
        // The parsed number is written too: chip RAM may hold an earlier edit of it.
        if (!ev || !cell.instrument) return { patches: [], noteUnchanged: false };
        if (cell.instrument > found.length && cell.instrument !== ev.instrument) return { patches: [], noteUnchanged: false, refusal: noInstrument };
        const index = cell.instrument - 1;
        return { patches: ev.instrument ? [[ev.flagsAt + 2, index >> 8], [ev.flagsAt + 3, index & 0xff]] : [], noteUnchanged: false };
      },
      growCell: (module, p, r, c, cell) => {
        const ev = eventAt[p]?.[c]?.[r];
        if (!ev) return cell.instrument && !cell.note ? 'no event starts on this row to select an instrument' : module;
        if (cell.instrument === ev.instrument) return module;
        if (cell.instrument > found.length) return noInstrument;
        // A cleared cell keeps its event (the encoder keeps the note word), so it keeps the instrument too.
        const resize = cell.instrument ? !ev.instrument : cell.note > 0;
        return resize ? resizeEvent(module, ev.flagsAt, cell.instrument) : module;
      },
      relayout: (module) => parseLMEFile(new Uint8Array(module).buffer, filename).uadePatternLayout,
    } satisfies UADEPatternLayout,
  };
}
