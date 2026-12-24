/**
 * WallyBebenParser.ts — Wally Beben music format parser (.wb / WB.*)
 *
 * Wally 'Hagar' Beben composed music for Amiga games including Dark Side,
 * Elite, Hammerfist, Hawkeye, and Total Eclipse.
 *
 * The file is a raw 68k executable with embedded player code and music data.
 * Data structures are located via opcode scanning:
 *   - Origin (load base): scan for 0x1039 (MOVE.B abs,D0)
 *   - Subsong count: scan for 0x223C (MOVE.L #n,D1)
 *   - SongsPtr table: scan for 0x41F9 (LEA abs,A0) after 0x223C
 *   - SamplesPtr table: scan for 0xE584 (ASL.L #2,D4) with preceding LEA
 *
 * SongsPtr table layout:
 *   [0..(n-1)*4-1] = voice sequence pointers (4 per subsong; n = the MOVE.L #n,D1 value)
 *   [(n-1)*4..]    = phrase/pattern data pointers
 *
 * Voice sequences: byte arrays terminated by 0xFF.
 *   byte < 0x80: phrase index (look up in phrase table)
 *   byte >= 0x80, != 0xFF: control command in voice stream
 *   byte == 0xFF: end of sequence
 *
 * Phrase data: byte stream per phrase:
 *   byte 0x00-0x23: note index into 36-entry period table (C-1 to B-3)
 *   byte >= 0x80: control/instrument command
 *   byte 0xFF: end of phrase
 *   byte 0x24-0x7F: rest/hold
 *
 * Reference: third-party/uade-3.05/amigasrc/players/wanted_team/WallyBeben/src/Wally Beben_v1.asm
 * Research: thoughts/shared/research/2026-04-05_wally-beben-format.md
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { Pattern, TrackerCell } from '@/types';
import type { InstrumentConfig } from '@/types/instrument';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { createSamplerInstrument, amigaNoteToXM } from './AmigaUtils';

// ── Binary helpers ────────────────────────────────────────────────────────────

function u16BE(buf: Uint8Array, off: number): number {
  return ((buf[off] << 8) | buf[off + 1]) >>> 0;
}

function u32BE(buf: Uint8Array, off: number): number {
  return (((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0);
}

// ── Format detection ──────────────────────────────────────────────────────────

export function isWallyBebenFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  const buf = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (buf.length < 10) return false;
  if (u16BE(buf, 0) !== 0x6000) return false;
  const d1 = u16BE(buf, 2);
  if (d1 === 0 || (d1 & 0x8000) || (d1 & 0x0001)) return false;
  if (u32BE(buf, 4) !== 0x48E7FFFE) return false;
  if (u16BE(buf, 8) !== 0x6100) return false;
  return true;
}

// ── Opcode scanning utilities ─────────────────────────────────────────────────

function findOrigin(buf: Uint8Array): number {
  // EP_WallyBeben InitPlayer: the MOVE.B abs,D0 after the first RTS reads the subsong byte that sits just past
  // that RTS, so origin = operand - (file offset past the RTS). Every table pointer is relocated against it.
  let rts = 0;
  while (rts + 2 <= buf.length && u16BE(buf, rts) !== 0x4E75) rts += 2;
  const subSongByte = rts + 2;
  for (let i = subSongByte; i + 6 <= buf.length; i += 2) {
    if (u16BE(buf, i) === 0x1039) return (u32BE(buf, i + 2) - subSongByte) >>> 0;
  }
  return 0;
}

function toFileOff(origin: number, absAddr: number, fileLen: number): number {
  const result = origin > 0x80000000
    ? ((absAddr - origin + 0x100000000) & 0xFFFFFFFF)
    : absAddr - origin;
  return (result > 0 && result < fileLen) ? result : -1;
}

function findSubsongCount(buf: Uint8Array): number {
  for (let i = 0; i < Math.min(0x200, buf.length - 6); i += 2) {
    if (u16BE(buf, i) === 0x223C) {
      return u32BE(buf, i + 2);
    }
  }
  return 1;
}

function findSongsPtr(buf: Uint8Array, origin: number): number {
  let past223c = false;
  for (let i = 0; i < Math.min(0x200, buf.length - 6); i += 2) {
    if (u16BE(buf, i) === 0x223C) past223c = true;
    if (past223c && u16BE(buf, i) === 0x41F9) {
      const foff = toFileOff(origin, u32BE(buf, i + 2), buf.length);
      return foff > 0 && foff + 4 < buf.length ? foff : -1;
    }
  }
  return -1;
}

function findSamplesPtr(buf: Uint8Array, origin: number): number {
  for (let i = 0; i < buf.length - 8; i += 2) {
    if (u16BE(buf, i) === 0xE584) {
      const leaPos = i - 4;
      if (leaPos >= 2) {
        const leaOp = u16BE(buf, leaPos - 2);
        if (leaOp === 0x41F9 || leaOp === 0x43F9) {
          const spOff = toFileOff(origin, u32BE(buf, leaPos), buf.length);
          if (spOff > 0 && spOff < buf.length) return spOff;
        }
      }
      break;
    }
  }
  return -1;
}

function readSongPtr(buf: Uint8Array, origin: number, songsOff: number, idx: number): number {
  const ptrOff = songsOff + idx * 4;
  if (ptrOff + 4 > buf.length) return -1;
  // The eagleplayer relocates every entry as a full longword (RelocSongs / RelocPos).
  return toFileOff(origin, u32BE(buf, ptrOff), buf.length);
}

/**
 * One note byte as a cell: 0x00-0x23 sound as notes (amigaNoteToXM(b + 1) = b + 13); the other note bytes keep
 * their raw value in eff2 so a write-back restores them byte for byte.
 */
function decodeWbNoteByte(b: number): TrackerCell {
  const note = b < 0x24 ? amigaNoteToXM(b + 1) : 0;
  return { note, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: b >= 0x24 ? b : 0 };
}

// ── The replayer's tick line (third-party/nuade/players/wallybeben/wb_replay.c) ────────────────────────────────
//
// Timing, as wb_replay.c runs it (the "wicked" build's grammar; quirks of other builds are not modelled):
// - output() (l.1112): `if (--tempo_ctr < 0) tempo_ctr = tempo`, so a step comes every tempo + 1 ticks; voices only
//   read events on a step (voice_tick l.1023), voices 3..0 in turn (play l.1128), so the last tempo set wins.
// - voice_tick (l.1036-1046): timer-- on each step, an event is read when it goes negative and read_event sets
//   timer = duration (start_note l.602): an event lasts duration + 1 steps. The sustain stop does not move the read.
// - read_event (l.622-737): [F0-FD tempo] [E0-EF wave] [C0-DF envelope] [80-BF duration, persists] [7A-7F effect +
//   params] note; FF ends the pattern and the next list entry is read in the same step; FE stops, FC starts a song.
// - load_pattern (l.392-425): list entries <= 0xC0 are patterns, higher ones set a transposition, FF restarts the
//   list (list_end l.376: SongEnd once all four voices have met their FF; the voices that met it earlier loop).
// shortcut: the summerolympiad-class builds (list patterns <= 0x7F, E0 wave byte) read differently; add their quirks
// when such a module joins the corpus.

export interface WallyBebenEvent {
  /** Step the event is read on (one step = tempo + 1 ticks) */
  step: number;
  /** Steps it lasts (duration + 1) */
  steps: number;
  duration: number;
  /** Phrase table index the event's note byte belongs to */
  phrase: number;
  noteOff: number;
  /** The event's duration byte (-1: it inherits the duration in force) */
  durOff: number;
  /** Where the event's duration byte sits or would sit (past its tempo / wave / envelope bytes) */
  durAt: number;
  /** Wave in force (0-15) */
  wave: number;
}

export interface WallyBebenTimeline {
  events: WallyBebenEvent[][];
  /** Steps up to the step on which the last voice meets the end of its list (SongEnd) */
  totalSteps: number;
  /** The tempo in force after each step where it changed (step 0 always present) */
  tempos: { step: number; tempo: number }[];
}

const WB_MAX_STEPS = 1 << 16;

export function walkWallyBeben(buf: Uint8Array, st: WallyBebenStructure): WallyBebenTimeline {
  const events: WallyBebenEvent[][] = [[], [], [], []];
  const tempos: { step: number; tempo: number }[] = [];
  if (st.phraseOffsets.length === 0 || st.seqOffsets.every((o) => o < 0)) return { events, totalSteps: 0, tempos };
  const at = (o: number): number => (o >= 0 && o < buf.length ? buf[o] : 0xff);
  const seqPos = [0, 0, 0, 0], stream = [-1, -1, -1, -1], phrase = [0, 0, 0, 0], timer = [0, 0, 0, 0];
  const duration = [0, 0, 0, 0], wave = [0, 0, 0, 0], open = [true, true, true, true];
  let tempo = -1, songEnd = false, stopped = false;
  const loadPattern = (v: number): boolean => {
    for (let pass = 0; pass < 512; pass++) {
      const entry = at(st.seqOffsets[v] + seqPos[v]++);
      if (entry === 0xff) {
        open[v] = false;
        if (!open.some(Boolean)) { open.fill(true); songEnd = true; }
      }
      if (entry <= 0xc0) {
        if (entry >= st.phraseOffsets.length) return false;
        stream[v] = st.phraseOffsets[entry];
        phrase[v] = entry;
        return true;
      }
      if (entry === 0xff) seqPos[v] = 0;
    }
    return false;
  };
  const readEvent = (v: number, step: number): boolean => {
    for (let pass = 0; pass < 64; pass++) {
      let p = stream[v];
      let b = at(p++);
      let ended = b === 0xff;
      if (b === 0xfe || b === 0xfc) { stopped = true; return false; }
      if (!ended && b > 0xef) { tempo = b & 0xf; b = at(p++); }
      if (!ended && b > 0xdf) { wave[v] = b & 0xf; b = at(p++); ended = b === 0xff; }
      if (!ended && b > 0xbf) { b = at(p++); ended = b === 0xff; }
      if (ended) { if (!loadPattern(v)) return false; continue; }
      const durAt = p - 1;
      let durOff = -1;
      if (b > 0x7f) { duration[v] = b & 0x3f; durOff = p - 1; b = at(p++); }
      if (b > 0x5f) {
        if (b === 0x7d || b === 0x7c || b === 0x7a) p++;
        else if (b === 0x7b) p += 2;
        if (b >= 0x7a) b = at(p++);
      }
      timer[v] = duration[v];
      events[v].push({ step, steps: duration[v] + 1, duration: duration[v], phrase: phrase[v], noteOff: p - 1, durOff, durAt, wave: wave[v] });
      stream[v] = p;
      return true;
    }
    return false;
  };
  for (let v = 3; v >= 0; v--) if (!loadPattern(v)) return { events, totalSteps: 0, tempos };
  songEnd = false;
  let step = 0;
  for (; step < WB_MAX_STEPS && !stopped; step++) {
    for (let v = 3; v >= 0; v--) {
      timer[v] = (timer[v] - 1) & 0xff;
      if (timer[v] >= 0x80 && !readEvent(v, step)) { stopped = true; break; }
    }
    if (songEnd) break;
    if (tempo >= 0 && tempos[tempos.length - 1]?.tempo !== tempo) tempos.push({ step, tempo });
  }
  // The events read on the SongEnd step start the next pass; a stop ends the song on its step.
  for (const list of events) while (list.length > 0 && list[list.length - 1].step >= step) list.pop();
  // shortcut: a song that never sets a tempo plays at the module's stored one; 3 (wicked) stands in until one shows up.
  if (tempos.length === 0 || tempos[0].step !== 0) tempos.unshift({ step: 0, tempo: tempos[0]?.tempo ?? 3 });
  return { events, totalSteps: step, tempos };
}

/** Steps per grid row: the gcd of every event's start step and the song length. */
export function wallyBebenRowSteps(tl: WallyBebenTimeline): number {
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  let g = tl.totalSteps;
  for (const list of tl.events) for (const e of list) g = gcd(g, e.step);
  return Math.max(1, g);
}

// ── Phrase and voice tables (shared by the parser and the exporter's add-note edit) ───────────────────────

export interface WallyBebenStructure {
  origin: number;
  /** File offset of the phrase pointer table (-1: none) */
  phraseTableStart: number;
  phraseOffsets: number[];
  /** Per voice, the file offset of its sequence list (subsong 1; -1: none) */
  seqOffsets: number[];
}

export function readWallyBebenStructure(buf: Uint8Array): WallyBebenStructure {
  const origin = findOrigin(buf);
  const nSubsongs = findSubsongCount(buf);
  const songsOff = findSongsPtr(buf, origin);
  // MOVE.L #n,D1 holds the subsong count + 1 (InitPlayer: subq.l #1,D0; lsl.l #4,D0 = the voice table size).
  const phraseTableStart = songsOff >= 0 ? songsOff + Math.max(0, nSubsongs - 1) * 4 * 4 : -1;
  const phraseOffsets: number[] = [];
  if (phraseTableStart > 0) {
    for (let i = 0; i < 256; i++) {
      const ptrOff = phraseTableStart + i * 4;
      if (ptrOff + 4 > buf.length) break;
      const absPtr = u32BE(buf, ptrOff);
      if (absPtr === 0) break;
      const off = toFileOff(origin, absPtr, buf.length);
      if (off < 0) break;
      phraseOffsets.push(off);
    }
  }
  const seqOffsets = [0, 1, 2, 3].map((v) => (songsOff >= 0 && phraseOffsets.length > 0 ? readSongPtr(buf, origin, songsOff, v) : -1));
  return { origin, phraseTableStart, phraseOffsets, seqOffsets };
}

// ── Main parser ───────────────────────────────────────────────────────────────

export function parseWallyBebenFile(buffer: ArrayBuffer, filename: string): TrackerSong {
  const buf = new Uint8Array(buffer);
  if (!isWallyBebenFormat(buf)) throw new Error('Not a Wally Beben module');

  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName.replace(/^wb\./i, '').replace(/\.wb$/i, '') || baseName;

  const origin = findOrigin(buf);

  // ── Extract samples ─────────────────────────────────────────────────────
  const instruments: InstrumentConfig[] = [];
  const samplesOff = findSamplesPtr(buf, origin);
  let numSamples = 0;

  if (samplesOff > 0) {
    for (let j = 0; j < 64; j++) {
      const ptr = u32BE(buf, samplesOff + j * 4);
      if (ptr === 0 || toFileOff(origin, ptr, buf.length) < 0) break;
      numSamples++;
    }

    for (let i = 0; i < numSamples; i++) {
      const pcmOff = toFileOff(origin, u32BE(buf, samplesOff + i * 4), buf.length);
      if (pcmOff < 0) {
        instruments.push({
          id: i + 1, name: '',
          type: 'synth' as const, synthType: 'Synth' as const,
          effects: [], volume: 0, pan: 0,
        } as InstrumentConfig);
        continue;
      }

      // Calculate sample length from next pointer or file end
      let lenBytes = 0;
      if (i + 1 < numSamples) {
        const nextOff = toFileOff(origin, u32BE(buf, samplesOff + (i + 1) * 4), buf.length);
        if (nextOff > pcmOff) lenBytes = nextOff - pcmOff;
      }
      if (lenBytes === 0) lenBytes = Math.min(buf.length - pcmOff, 0x10000);

      if (lenBytes <= 0 || pcmOff + lenBytes > buf.length) {
        instruments.push({
          id: i + 1, name: '',
          type: 'synth' as const, synthType: 'Synth' as const,
          effects: [], volume: 0, pan: 0,
        } as InstrumentConfig);
        continue;
      }

      const pcm = new Uint8Array(lenBytes);
      for (let k = 0; k < lenBytes; k++) pcm[k] = buf[pcmOff + k];

      instruments.push(createSamplerInstrument(
        i + 1, '', pcm, 64, 8287, 0, 0,
      ));
    }
  }

  if (instruments.length === 0) {
    instruments.push({
      id: 1, name: '',
      type: 'synth' as const, synthType: 'Synth' as const,
      effects: [], volume: 0, pan: 0,
    } as InstrumentConfig);
  }

  // ── One grid row per rowSteps replayer steps, all voices on the replayer's step line ──────────────
  const st = readWallyBebenStructure(buf);
  const tl = walkWallyBeben(buf, st);
  const rowSteps = wallyBebenRowSteps(tl);
  const speedAt = (tempo: number): number => Math.min(0xff, rowSteps * (tempo + 1));
  const patterns: Pattern[] = [];
  const songPositions: number[] = [];
  // cellOffsetMap: keyed by "patIdx-channel-row" → file byte offset of the event's note byte
  const cellOffsetMap = new Map<string, number>();
  const ROWS = 64;
  const totalRows = Math.ceil(tl.totalSteps / rowSteps);
  const empty = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
  const numPats = Math.ceil(totalRows / ROWS);
  const grid: TrackerCell[][][] = Array.from({ length: numPats }, (_, p) =>
    Array.from({ length: 4 }, () => Array.from({ length: Math.min(ROWS, totalRows - p * ROWS) }, empty)));
  for (let v = 0; v < 4; v++) {
    for (const e of tl.events[v]) {
      const row = e.step / rowSteps, p = Math.floor(row / ROWS), r = row % ROWS;
      grid[p][v][r] = { ...decodeWbNoteByte(buf[e.noteOff]), instrument: e.wave + 1 };
      cellOffsetMap.set(`${p}-${v}-${r}`, e.noteOff);
    }
  }
  // A tempo set on a step times the gap after it: Fxx on voice 1's row (row 0 carries the first as initialSpeed).
  for (const t of tl.tempos.slice(1)) {
    const row = Math.floor(t.step / rowSteps);
    if (row >= totalRows) continue;
    const cell = grid[Math.floor(row / ROWS)][0][row % ROWS];
    cell.effTyp = 0x0f; cell.eff = speedAt(t.tempo);
  }
  for (let p = 0; p < numPats; p++) {
    patterns.push({
      id: `pattern-${p}`, name: `Pattern ${p}`, length: grid[p][0].length,
      channels: grid[p].map((rows, v) => ({
        id: `channel-${v}`, name: `Channel ${v + 1}`,
        muted: false, solo: false, collapsed: false,
        volume: 100, pan: (v === 0 || v === 3) ? -50 : 50,
        instrumentId: null, color: null, rows,
      })),
      importMetadata: {
        sourceFormat: 'MOD' as const, sourceFile: filename,
        importedAt: new Date().toISOString(), originalChannelCount: 4,
        originalPatternCount: numPats, originalInstrumentCount: instruments.length,
      },
    });
    songPositions.push(p);
  }

  // Fallback
  if (patterns.length === 0) {
    const emptyRows: TrackerCell[] = Array.from({ length: 64 }, () => ({
      note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
    }));
    patterns.push({
      id: 'pattern-0', name: 'Pattern 0', length: 64,
      channels: Array.from({ length: 4 }, (_, ch) => ({
        id: `channel-${ch}`, name: `Channel ${ch + 1}`,
        muted: false, solo: false, collapsed: false,
        volume: 100, pan: (ch === 0 || ch === 3) ? -50 : 50,
        instrumentId: null, color: null, rows: emptyRows,
      })),
      importMetadata: {
        sourceFormat: 'MOD' as const, sourceFile: filename,
        importedAt: new Date().toISOString(), originalChannelCount: 4,
        originalPatternCount: 1, originalInstrumentCount: instruments.length,
      },
    });
    songPositions.push(0);
  }

  // ── Build UADEPatternLayout for live editing ────────────────────────────
  const wallyBebenLayout: UADEPatternLayout = {
    formatId: 'wallyBeben',
    patternDataFileOffset: 0, // not used — getCellFileOffset is custom
    bytesPerCell: 1,
    rowsPerPattern: patterns.length > 0 ? patterns[0].length : 64,
    numChannels: 4,
    numPatterns: patterns.length,
    moduleSize: buf.byteLength,
    encodeCell: (cell: TrackerCell): Uint8Array => {
      const out = new Uint8Array(1);
      if (cell.note > 0) {
        // XM note back to WB note index: amigaNoteToXM adds 12, undo that, then -1 for 0-based
        const wbIdx = cell.note - 12 - 1;
        out[0] = (wbIdx >= 0 && wbIdx <= 0x23) ? wbIdx : 0x24;
      } else {
        // Rest: restore the original rest byte preserved in eff2 (0x24-0x7F). Edited/new
        // rest cells (eff2 outside that range) collapse to the canonical rest 0x24.
        const rb = cell.eff2 ?? 0;
        out[0] = (rb >= 0x24 && rb <= 0x7F) ? rb : 0x24;
      }
      return out;
    },
    decodeCell: (raw: Uint8Array): TrackerCell => decodeWbNoteByte(raw[0]),
    getCellFileOffset: (pattern: number, row: number, channel: number): number => {
      return cellOffsetMap.get(`${pattern}-${channel}-${row}`) ?? -1;
    },
  };

  return {
    name: `${moduleName} [Wally Beben]`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions,
    songLength: songPositions.length,
    restartPosition: 0,
    numChannels: 4,
    initialSpeed: speedAt(tl.tempos[0]?.tempo ?? 3),
    initialBPM: 125,
    // The replayer's first tick only starts the song; the second reads the first events (nuade wb_replay.c FIRST_PLAY_TICK).
    uadePlayerFirstTick: 1,
    linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    uadePatternLayout: wallyBebenLayout,
  };
}
