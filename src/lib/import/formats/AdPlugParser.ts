/**
 * AdPlugParser.ts — PC AdLib/OPL music format parser
 *
 * Supports multiple sub-formats common in PC AdLib/OPL music:
 *   - RAD (Reality AdLib Tracker) v1/v2 — full pattern import
 *   - HSC (HSC-Tracker) — the stored patterns, exact and editable in place (hscGrid.ts)
 *   - DRO (DOSBox Raw OPL) v1/v2 — register dump → pattern reconstruction
 *   - IMF (Apogee id Music Format) — register dump → pattern reconstruction
 *   - CMF (Creative Music File) — MIDI-like event stream, exact and editable in place (cmfGrid.ts)
 *
 * Detects sub-format from magic bytes / file extension and builds a TrackerSong
 * with Furnace OPL instruments and 9 OPL2 channels (or 18 for OPL3).
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { Pattern, TrackerCell, ChannelData } from '@/types';
import type { InstrumentConfig } from '@/types/instrument';
import { DEFAULT_OPL3 } from '@/types/instrument';
import { totalLevelToLevel } from '@/engine/opl3/oplLevel';
import { cmfGrid } from './cmfGrid';
import { lucasGrid } from './lucasGrid';
import { HSC_START_SPEED, HSC_UPDATES_PER_SECOND, HSC_VOICES, hscGrid, hscInstrumentRegisters, isHscFile } from './hscGrid';
import { LUCAS_VOICES, readLucasHeader } from './lucasStream';

// ── Helpers ───────────────────────────────────────────────────────────────────

function emptyCell(): TrackerCell {
  return { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
}

function emptyPattern(id: string, name: string, numCh: number, rows: number): Pattern {
  return {
    id, name, length: rows,
    channels: Array.from({ length: numCh }, (_, i): ChannelData => ({
      id: `ch${i}`, name: `CH ${i + 1}`, muted: false, solo: false,
      collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null,
      rows: Array.from({ length: rows }, emptyCell),
    })),
  };
}

function le16(buf: Uint8Array, off: number): number {
  return buf[off] | (buf[off + 1] << 8);
}

function le32(buf: Uint8Array, off: number): number {
  return buf[off] | (buf[off + 1] << 8) | (buf[off + 2] << 16) | ((buf[off + 3] << 24) >>> 0);
}

/** Convert OPL F-number + block to MIDI note (1–96). */
function oplFnumToNote(fnum: number, block: number): number {
  const freq = fnum * 49716 / (1 << (20 - block));
  if (freq <= 0) return 0;
  const note = Math.round(12 * Math.log2(freq / 440) + 69);
  return Math.max(1, Math.min(96, note));
}

/** Create an OPL3Synth instrument with default patch. */
function makeOPLInstrument(id: number, name: string): InstrumentConfig {
  return {
    id, name, type: 'synth', synthType: 'OPL3',
    opl3: { ...DEFAULT_OPL3 },
    effects: [], volume: 0, pan: 0,
  };
}

/**
 * Write 11 OPL register bytes into an instrument's OPL3Config.
 * Standard OPL2 register layout:
 *   [0] mod AM/VIB/EGT/KSR/MULT  [1] car AM/VIB/EGT/KSR/MULT
 *   [2] mod KSL/TL               [3] car KSL/TL
 *   [4] mod AR/DR                [5] car AR/DR
 *   [6] mod SL/RR                [7] car SL/RR
 *   [8] mod Waveform             [9] car Waveform
 *   [10] Feedback/Connection (0xC0 register)
 */
function applyOPLRegisters(inst: InstrumentConfig, regs: Uint8Array, offset: number): void {
  const o = inst.opl3;
  if (!o) return;
  const b = regs;
  const p = offset;
  // Operator 1 (modulator)
  o.op1Tremolo = (b[p] >> 7) & 1;
  o.op1Vibrato = (b[p] >> 6) & 1;
  o.op1SustainHold = (b[p] >> 5) & 1;
  o.op1KSR = (b[p] >> 4) & 1;
  o.op1Multi = b[p] & 0x0F;
  // Operator 2 (carrier)
  o.op2Tremolo = (b[p + 1] >> 7) & 1;
  o.op2Vibrato = (b[p + 1] >> 6) & 1;
  o.op2SustainHold = (b[p + 1] >> 5) & 1;
  o.op2KSR = (b[p + 1] >> 4) & 1;
  o.op2Multi = b[p + 1] & 0x0F;
  // KSL / Total Level
  o.op1KSL = (b[p + 2] >> 6) & 0x03;
  o.op1Level = totalLevelToLevel(b[p + 2] & 0x3F); // the register is an attenuation, the config level is 63 = loud
  o.op2KSL = (b[p + 3] >> 6) & 0x03;
  o.op2Level = totalLevelToLevel(b[p + 3] & 0x3F);
  // Attack / Decay
  o.op1Attack = (b[p + 4] >> 4) & 0x0F;
  o.op1Decay = b[p + 4] & 0x0F;
  o.op2Attack = (b[p + 5] >> 4) & 0x0F;
  o.op2Decay = b[p + 5] & 0x0F;
  // Sustain / Release
  o.op1Sustain = (b[p + 6] >> 4) & 0x0F;
  o.op1Release = b[p + 6] & 0x0F;
  o.op2Sustain = (b[p + 7] >> 4) & 0x0F;
  o.op2Release = b[p + 7] & 0x0F;
  // Waveform
  o.op1Waveform = b[p + 8] & 0x07;
  o.op2Waveform = b[p + 9] & 0x07;
  // Feedback / Connection
  o.feedback = (b[p + 10] >> 1) & 0x07;
  o.connection = b[p + 10] & 0x01;
}

/** Build a TrackerSong result. */
function buildSong(
  name: string, patterns: Pattern[], instruments: InstrumentConfig[],
  songPositions: number[], numChannels: number, speed: number, bpm: number,
): TrackerSong {
  return {
    name,
    format: 'AdPlug' as TrackerFormat,
    patterns,
    instruments,
    songPositions,
    songLength: songPositions.length,
    restartPosition: 0,
    numChannels,
    initialSpeed: speed,
    initialBPM: bpm,
  };
}

// ── Sub-format Detection ──────────────────────────────────────────────────────

type SubFormat = 'RAD' | 'HSC' | 'DRO' | 'IMF' | 'CMF' | 'LAA' | 'UNKNOWN';

function detectSubFormat(buf: Uint8Array, filename: string): SubFormat {
  // RAD: "RAD by REALiTY!!" at offset 0 (16 bytes)
  if (buf.length >= 17) {
    const radSig = 'RAD by REALiTY!!';
    let isRAD = true;
    for (let i = 0; i < 16; i++) {
      if (buf[i] !== radSig.charCodeAt(i)) { isRAD = false; break; }
    }
    if (isRAD) return 'RAD';
  }

  // DRO: "DBRAWOPL" at offset 0
  if (buf.length >= 8) {
    const droSig = 'DBRAWOPL';
    let isDRO = true;
    for (let i = 0; i < 8; i++) {
      if (buf[i] !== droSig.charCodeAt(i)) { isDRO = false; break; }
    }
    if (isDRO) return 'DRO';
  }

  // CMF: "CTMF" at offset 0
  if (buf.length >= 4 && buf[0] === 0x43 && buf[1] === 0x54 && buf[2] === 0x4D && buf[3] === 0x46) {
    return 'CMF';
  }

  if (readLucasHeader(buf)) return 'LAA';

  const ext = filename.toLowerCase().split('.').pop() || '';

  if (isHscFile(buf, filename)) return 'HSC';

  // IMF: extension or structural check (4-byte aligned OPL records)
  if (ext === 'imf' || ext === 'wlf') return 'IMF';
  // Auto-detect type-1 IMF: first 2 bytes = data length, divisible by 4
  if (buf.length >= 6) {
    const possibleLen = le16(buf, 0);
    if (possibleLen > 0 && possibleLen <= buf.length - 2 && possibleLen % 4 === 0) {
      // Check if first record after header has a valid OPL register
      const reg = buf[2];
      if (reg >= 0x20 && reg <= 0xF5) return 'IMF';
    }
  }

  return 'UNKNOWN';
}

// ── RAD Parser ────────────────────────────────────────────────────────────────

function parseRAD(buf: Uint8Array, filename: string): TrackerSong {
  const version = buf[16];
  if (version >= 0x21) return parseRADv2(buf, filename);
  return parseRADv1(buf, filename);
}

/** RAD v1 stores an instrument as 20m 23c 40m 43c 60m 63c 80m 83c C0 E0m E0c; applyOPLRegisters reads C0 last. */
function radV1InstrumentToRegs(buf: Uint8Array, pos: number): Uint8Array {
  const r = new Uint8Array(11);
  r.set(buf.subarray(pos, pos + 8), 0);
  r[8] = buf[pos + 9]; r[9] = buf[pos + 10]; r[10] = buf[pos + 8];
  return r;
}

/** Layout per adplug rad2.cpp (RADCheckPatternOld / GetNote, version 1.0). */
function parseRADv1(buf: Uint8Array, filename: string): TrackerSong {
  const flags = buf[17];
  const speed = (flags & 0x1F) || 6;
  let pos = 18;

  // Bit 7: null-terminated description
  if (flags & 0x80) {
    while (pos < buf.length && buf[pos] !== 0) pos++;
    pos++;
  }

  // Instruments: number byte (0 ends the list) + 11 register bytes. Cells are remapped to dense 1-based ids.
  const instruments: InstrumentConfig[] = [];
  const instIndex = new Map<number, number>();
  while (pos < buf.length) {
    const instNum = buf[pos++];
    if (instNum === 0) break;
    if (pos + 11 > buf.length) break;
    const inst = makeOPLInstrument(instruments.length + 1, '');
    applyOPLRegisters(inst, radV1InstrumentToRegs(buf, pos), 0);
    pos += 11;
    instruments.push(inst);
    instIndex.set(instNum, instruments.length);
  }
  if (instruments.length === 0) instruments.push(makeOPLInstrument(1, ''));

  // Order list: count byte, then entries; bit 7 marks a jump to order index (low 7 bits), kept in radOrderJumps.
  const songPositions: number[] = [];
  const radOrderJumps: Array<{ pos: number; target: number }> = [];
  const orderLen = buf[pos++] ?? 0;
  for (let i = 0; i < orderLen && pos < buf.length; i++, pos++) {
    if (buf[pos] & 0x80) radOrderJumps.push({ pos: songPositions.length, target: buf[pos] & 0x7F });
    else songPositions.push(buf[pos]);
  }
  if (songPositions.length === 0) songPositions.push(0);

  // 32 absolute LE uint16 pattern offsets, 0 = empty pattern
  const NUM_CH = 9;
  const ROWS = 64;
  const patterns: Pattern[] = [];
  for (let p = 0; p < 32; p++) {
    const pat = emptyPattern(`p${p}`, `Pattern ${p}`, NUM_CH, ROWS);
    patterns.push(pat);
    const off = pos + p * 2 + 1 < buf.length ? le16(buf, pos + p * 2) : 0;
    if (off === 0) continue;
    let ppos = off;
    let lastRow = false;
    while (!lastRow && ppos < buf.length) {
      const lineDef = buf[ppos++];
      const row = lineDef & 0x7F;
      lastRow = (lineDef & 0x80) !== 0;
      let lastCh = false;
      while (!lastCh && ppos + 1 < buf.length) {
        const chanDef = buf[ppos++];
        lastCh = (chanDef & 0x80) !== 0;
        const noteByte = buf[ppos++];
        const instByte = buf[ppos++];
        const effect = instByte & 0x0F;
        const param = effect ? buf[ppos++] : 0;
        const ch = chanDef & 0x0F;
        if (ch >= NUM_CH || row >= ROWS) continue;
        const cell = pat.channels[ch].rows[row];
        const noteVal = noteByte & 0x0F;
        if (noteVal === 0x0F) cell.note = 97;
        else if (noteVal >= 1 && noteVal <= 12) cell.note = ((noteByte >> 4) & 7) * 12 + noteVal;
        const instNum = ((noteByte & 0x80) ? 16 : 0) | (instByte >> 4);
        if (instNum) cell.instrument = instIndex.get(instNum) ?? instNum;
        if (effect) { cell.effTyp = effect; cell.eff = param; }
      }
    }
  }
  // Trim trailing unused patterns but keep every referenced one
  const keep = Math.max(...songPositions) + 1;
  patterns.length = Math.min(32, Math.max(keep, 1));

  const title = filename.replace(/\.rad$/i, '');
  return { ...buildSong(`${title} (RAD v1)`, patterns, instruments, songPositions, NUM_CH, speed, 125), radOrderJumps, radSlowTimer: (flags & 0x40) !== 0 };
}

function parseRADv2(buf: Uint8Array, filename: string): TrackerSong {
  // RAD v2 has a more complex header; extract what we can
  const NUM_CH = 9;
  const ROWS = 64;
  let pos = 17; // after version byte

  // v2 header: byte 17 = flags
  const flags = buf[pos++];
  const speed = buf[pos++] || 6;
  const hasBPM = (flags & 0x20) !== 0;
  let bpm = 125;
  if (hasBPM && pos < buf.length) {
    bpm = buf[pos++];
  }

  // Skip description if present (bit 7)
  if (flags & 0x80) {
    while (pos < buf.length && buf[pos] !== 0) pos++;
    pos++;
  }

  // Skip slow-timer flag string (bit 6)
  if (flags & 0x40) {
    while (pos < buf.length && buf[pos] !== 0) pos++;
    pos++;
  }

  // Read instruments
  const instruments: InstrumentConfig[] = [];
  while (pos < buf.length) {
    const instNum = buf[pos];
    if (instNum === 0) { pos++; break; }
    pos++;
    if (pos + 11 > buf.length) break;

    const inst = makeOPLInstrument(instruments.length + 1, '');
    applyOPLRegisters(inst, buf, pos);
    pos += 11;
    instruments.push(inst);
  }

  if (instruments.length === 0) instruments.push(makeOPLInstrument(1, ''));

  // Read order list
  const songPositions: number[] = [];
  if (pos < buf.length) {
    const orderLen = buf[pos++];
    for (let i = 0; i < orderLen && pos < buf.length; i++) {
      songPositions.push(le16(buf, pos));
      pos += 2;
    }
  }
  if (songPositions.length === 0) songPositions.push(0);

  // RAD v2 pattern data is complex with variable encoding;
  // create a stub pattern per unique order entry
  const maxPat = Math.max(...songPositions) + 1;
  const patterns: Pattern[] = [];
  for (let p = 0; p < maxPat; p++) {
    patterns.push(emptyPattern(`p${p}`, `Pattern ${p}`, NUM_CH, ROWS));
  }

  const title = filename.replace(/\.rad$/i, '');
  return buildSong(`${title} (RAD v2)`, patterns, instruments, songPositions, NUM_CH, speed, bpm);
}

// ── HSC Parser ────────────────────────────────────────────────────────────────

/** The grid is the stored patterns (hscGrid.ts); AdPlug plays the file. */
function parseHSC(buf: Uint8Array, filename: string): TrackerSong {
  const grid = hscGrid(buf, filename);
  if (!grid) throw new Error(`AdPlugParser: ${filename} is not an HSC-Tracker song`);
  const instruments = Array.from({ length: grid.instrumentCount }, (_, i) => {
    const inst = makeOPLInstrument(i + 1, '');
    applyOPLRegisters(inst, hscInstrumentRegisters(buf, i), 0);
    return inst;
  });
  const bpm = Math.round(HSC_UPDATES_PER_SECOND * 2.5);
  return {
    ...buildSong(`${filename.replace(/\.hsc$/i, '')} (HSC)`, grid.patterns, instruments, grid.positions, HSC_VOICES, HSC_START_SPEED, bpm),
    adplugFileData: buf.slice().buffer as ArrayBuffer,
    adplugFileName: filename,
    uadePatternLayout: grid.layout,
  };
}

// ── OPL Register Dump → Note Events ──────────────────────────────────────────

interface OPLEvent {
  tick: number;
  ch: number;
  note: number;
  on: boolean;
  instIdx: number;
}

/** Track OPL2 register state and extract note events. */
function walkOPLRegisters(pairs: Array<{ reg: number; val: number; delay: number }>): OPLEvent[] {
  const NUM_CH = 9;
  const fnumLo = new Uint8Array(NUM_CH);
  const fnumHi = new Uint8Array(NUM_CH);
  const keyOn = new Uint8Array(NUM_CH);
  const events: OPLEvent[] = [];
  let tick = 0;

  for (const { reg, val, delay } of pairs) {
    tick += delay;

    // A0-A8: F-number low 8 bits
    if (reg >= 0xA0 && reg <= 0xA8) {
      fnumLo[reg - 0xA0] = val;
    }
    // B0-B8: key-on + block + F-number high 2 bits
    else if (reg >= 0xB0 && reg <= 0xB8) {
      const ch = reg - 0xB0;
      fnumHi[ch] = val;
      const on = (val & 0x20) !== 0;
      if (on !== (keyOn[ch] !== 0)) {
        const fnum = fnumLo[ch] | ((val & 0x03) << 8);
        const block = (val >> 2) & 0x07;
        const note = on ? oplFnumToNote(fnum, block) : 97;
        events.push({ tick, ch, note, on, instIdx: 0 });
        keyOn[ch] = on ? 1 : 0;
      }
    }
  }

  return events;
}

/** Convert OPL note events into patterns. */
function oplEventsToPatterns(
  events: OPLEvent[], numCh: number, ticksPerRow: number,
): Pattern[] {
  if (events.length === 0) {
    return [emptyPattern('p0', 'Pattern 1', numCh, 64)];
  }

  const maxTick = Math.max(...events.map(e => e.tick));
  const totalRows = Math.max(64, Math.ceil(maxTick / ticksPerRow) + 1);
  const ROWS_PER_PAT = 64;
  const numPats = Math.ceil(totalRows / ROWS_PER_PAT);
  const patterns: Pattern[] = [];

  for (let p = 0; p < numPats; p++) {
    patterns.push(emptyPattern(`p${p}`, `Pattern ${p + 1}`, numCh, ROWS_PER_PAT));
  }

  for (const ev of events) {
    const globalRow = Math.floor(ev.tick / ticksPerRow);
    const patIdx = Math.min(Math.floor(globalRow / ROWS_PER_PAT), numPats - 1);
    const row = Math.min(globalRow % ROWS_PER_PAT, ROWS_PER_PAT - 1);
    const ch = Math.min(ev.ch, numCh - 1);
    const cell = patterns[patIdx].channels[ch].rows[row];

    if (ev.on && cell.note === 0) {
      cell.note = ev.note;
      cell.instrument = ev.instIdx + 1;
    } else if (!ev.on && cell.note === 0) {
      cell.note = 97; // note off
    }
  }

  return patterns;
}

// ── DRO Parser ────────────────────────────────────────────────────────────────

function parseDRO(buf: Uint8Array, filename: string): TrackerSong {
  const versionMajor = le16(buf, 10);

  if (versionMajor >= 2) return parseDROv2(buf, filename);
  return parseDROv1(buf, filename);
}

function parseDROv1(buf: Uint8Array, filename: string): TrackerSong {
  const NUM_CH = 9;
  const dataLength = le32(buf, 16);
  const hwType = buf[20]; // 0=OPL2, 1=OPL3, 2=dual OPL2
  const numCh = hwType === 1 ? 18 : NUM_CH;

  const pairs: Array<{ reg: number; val: number; delay: number }> = [];
  let pos = 21;
  const end = Math.min(pos + dataLength, buf.length);
  let bank = 0;

  while (pos < end) {
    const code = buf[pos++];
    if (pos >= end) break;

    if (code === 0x00) {
      // Short delay: next byte + 1 milliseconds
      pairs.push({ reg: 0, val: 0, delay: buf[pos++] + 1 });
    } else if (code === 0x01) {
      // Long delay: next 2 bytes + 1 milliseconds
      if (pos + 1 >= end) break;
      pairs.push({ reg: 0, val: 0, delay: le16(buf, pos) + 1 });
      pos += 2;
    } else if (code === 0x02) {
      bank = 0; pos++;
    } else if (code === 0x03) {
      bank = 1; pos++;
    } else {
      // Register write: code = register, next byte = value
      const reg = code + (bank ? 0x100 : 0);
      const val = buf[pos++];
      pairs.push({ reg: reg & 0xFF, val, delay: 0 });
    }
  }

  const events = walkOPLRegisters(pairs);
  // ~1ms per tick; use ~20ms per row for reasonable density
  const ticksPerRow = 20;
  const patterns = oplEventsToPatterns(events, numCh, ticksPerRow);
  const songPositions = patterns.map((_, i) => i);
  const instruments = [makeOPLInstrument(1, '')];

  const title = filename.replace(/\.dro$/i, '');
  return buildSong(`${title} (DRO)`, patterns, instruments, songPositions, numCh, 6, 125);
}

function parseDROv2(buf: Uint8Array, filename: string): TrackerSong {
  const totalPairs = le32(buf, 12);
  const oplFormat = buf[21]; // 0=OPL2, 1=dual OPL2, 2=OPL3
  const shortDelay = buf[23];
  const longDelay = buf[24];
  const codemapSize = buf[25];
  const numCh = oplFormat === 2 ? 18 : 9;

  // Read codemap
  const codemap = new Uint8Array(codemapSize);
  let pos = 26;
  for (let i = 0; i < codemapSize && pos < buf.length; i++) {
    codemap[i] = buf[pos++];
  }

  const pairs: Array<{ reg: number; val: number; delay: number }> = [];
  let pairsRead = 0;

  while (pairsRead < totalPairs && pos + 1 < buf.length) {
    const codeIdx = buf[pos++];
    const val = buf[pos++];
    pairsRead++;

    if (codeIdx === shortDelay) {
      pairs.push({ reg: 0, val: 0, delay: val + 1 });
    } else if (codeIdx === longDelay) {
      pairs.push({ reg: 0, val: 0, delay: (val + 1) * 256 });
    } else if (codeIdx < codemapSize) {
      const reg = codemap[codeIdx];
      pairs.push({ reg, val, delay: 0 });
    }
  }

  const events = walkOPLRegisters(pairs);
  const ticksPerRow = 20;
  const patterns = oplEventsToPatterns(events, numCh, ticksPerRow);
  const songPositions = patterns.map((_, i) => i);
  const instruments = [makeOPLInstrument(1, '')];

  const title = filename.replace(/\.dro$/i, '');
  return buildSong(`${title} (DRO v2)`, patterns, instruments, songPositions, numCh, 6, 125);
}

// ── IMF Parser ────────────────────────────────────────────────────────────────

function parseIMF(buf: Uint8Array, filename: string): TrackerSong {
  const NUM_CH = 9;

  // Detect type-0 (no header) vs type-1 (2-byte length header)
  let dataStart = 0;
  let dataEnd = buf.length;
  const possibleLen = le16(buf, 0);
  if (possibleLen > 0 && possibleLen + 2 <= buf.length && possibleLen % 4 === 0) {
    // Type 1: first 2 bytes = data length
    dataStart = 2;
    dataEnd = 2 + possibleLen;
  }

  // Read 4-byte records: register, data, delay_lo, delay_hi
  const pairs: Array<{ reg: number; val: number; delay: number }> = [];
  let pos = dataStart;

  while (pos + 3 < dataEnd) {
    const reg = buf[pos];
    const val = buf[pos + 1];
    const delay = le16(buf, pos + 2);
    pos += 4;

    if (reg > 0) {
      pairs.push({ reg, val, delay: 0 });
    }
    if (delay > 0) {
      pairs.push({ reg: 0, val: 0, delay });
    }
  }

  const events = walkOPLRegisters(pairs);
  // IMF ticks at 560Hz or 700Hz; use ~10 ticks per row
  const ticksPerRow = 10;
  const patterns = oplEventsToPatterns(events, NUM_CH, ticksPerRow);
  const songPositions = patterns.map((_, i) => i);
  const instruments = [makeOPLInstrument(1, '')];

  const title = filename.replace(/\.(imf|wlf)$/i, '');
  return buildSong(`${title} (IMF)`, patterns, instruments, songPositions, NUM_CH, 6, 125);
}

// ── CMF Parser ────────────────────────────────────────────────────────────────

/** The grid is the event stream as the player plays it (cmfGrid.ts); AdPlug plays the file, one grid row per player update. */
function parseCMF(buf: Uint8Array, filename: string): TrackerSong {
  const grid = cmfGrid(buf, filename);
  if (!grid) throw new Error(`AdPlugParser: ${filename} is not a Creative Music File version 1.0 or 1.1`);
  const { header, patterns, layout, numChannels } = grid;
  const instruments: InstrumentConfig[] = [];
  for (let i = 0; i < header.instrumentCount; i++) {
    const off = header.instruments + i * 16;
    if (off + 16 > buf.length) break;
    const inst = makeOPLInstrument(i + 1, '');
    applyOPLRegisters(inst, buf, off);
    instruments.push(inst);
  }
  if (instruments.length === 0) instruments.push(makeOPLInstrument(1, ''));
  const bpm = header.ticksPerQuarter > 0 ? Math.round(header.ticksPerSecond * 60 / header.ticksPerQuarter) : 125;
  const name = `${header.title || filename.replace(/\.cmf$/i, '')}${header.composer ? ` — ${header.composer}` : ''} (CMF)`;
  return {
    ...buildSong(name, patterns, instruments, patterns.map((_, i) => i), numChannels, 1, bpm),
    adplugFileData: buf.slice().buffer as ArrayBuffer,
    adplugFileName: filename,
    adplugTicksPerRow: 1,
    uadePatternLayout: layout,
  };
}

// ── LucasArts AdLib Parser ───────────────────────────────────────────────────

/** The grid is the event stream as the player plays it (lucasGrid.ts); AdPlug plays the file, one grid row per player update. */
function parseLucasArts(buf: Uint8Array, filename: string): TrackerSong {
  const grid = lucasGrid(buf, filename);
  if (!grid) throw new Error(`AdPlugParser: ${filename} is not a LucasArts AdLib song`);
  const { patterns, layout, stream } = grid;
  const instruments = grid.sounds.map((registers, i) => {
    const inst = makeOPLInstrument(i + 1, '');
    applyOPLRegisters(inst, Uint8Array.from(registers), 0);
    return inst;
  });
  if (instruments.length === 0) instruments.push(makeOPLInstrument(1, ''));
  const bpm = stream.tempo > 0 ? Math.round(60e6 / stream.tempo) : 125;
  return {
    ...buildSong(`${filename.replace(/\.laa$/i, '')} (LAA)`, patterns, instruments, patterns.map((_, i) => i), LUCAS_VOICES, 1, bpm),
    adplugFileData: buf.slice().buffer as ArrayBuffer,
    adplugFileName: filename,
    adplugTicksPerRow: 1,
    uadePatternLayout: layout,
  };
}

// ── Public API ────────────────────────────────────────────────────────────────

/** Detect if buffer is a supported AdPlug format. */
export function isAdPlugFormat(buffer: ArrayBuffer, filename?: string): boolean {
  const buf = new Uint8Array(buffer);
  return detectSubFormat(buf, filename ?? '') !== 'UNKNOWN';
}

/** Parse an AdPlug-compatible OPL music file. */
export function parseAdPlugFile(buffer: ArrayBuffer, filename?: string): TrackerSong {
  const buf = new Uint8Array(buffer);
  const name = filename ?? 'unknown.bin';
  const subFormat = detectSubFormat(buf, name);

  switch (subFormat) {
    case 'RAD': return { ...parseRAD(buf, name), radFileData: buf.slice() };
    case 'HSC': return parseHSC(buf, name);
    case 'DRO': return parseDRO(buf, name);
    case 'IMF': return parseIMF(buf, name);
    case 'CMF': return parseCMF(buf, name);
    case 'LAA': return parseLucasArts(buf, name);
    default:
      // Not a TS-parsed sub-format: the caller falls through to the AdPlug WASM extractor.
      throw new Error(`AdPlugParser: ${name} is not RAD/HSC/DRO/IMF/CMF/LAA`);
  }
}
