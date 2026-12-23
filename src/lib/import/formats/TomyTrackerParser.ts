/**
 * TomyTrackerParser.ts — Tomy Tracker Amiga music format native parser
 *
 * Tomy Tracker is an Amiga music format identified by a specific
 * size-based structural signature at the start of the file.
 *
 * Detection (from UADE Tomy Tracker_v2.asm, DTP_Check2 routine):
 *   1. File size >= 1728 bytes (704 + 1024)
 *   2. u32BE(0) = D1: must be >= 1, <= 0x200000, and even (bit 0 clear)
 *   3. u32BE(4) = D2: must equal D1 and be even
 *   4. (D2 - 704) % 1024 == 0 — pattern data must divide evenly by 1024
 *
 * File prefix: SG. (e.g. SG.SomeSong)
 *
 * Single-file format. Actual audio playback is delegated to UADE.
 *
 * Reference: third-party/uade-3.05/amigasrc/players/wanted_team/TomyTracker/src/Tomy Tracker_v2.asm
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { AMIGA_RATE_AT_C2, createSamplerInstrument } from './AmigaUtils';
import { decodeTomyCell, encodeTomyCell, tomyCellRefusal, TOMY_BYTES_PER_CELL } from '@/engine/uade/encoders/TomyTrackerEncoder';

// ── Constants ─────────────────────────────────────────────────────────────

/** Minimum file size (704 base + 1024 pattern). */
const MIN_FILE_SIZE = 1728;

/** Instrument records of 14 bytes from offset 8 (TMY_INSTRUMENTS). */
const MAX_SAMPLES = 31;

/** Maximum value for the D1/D2 size field (2 MB). */
const MAX_SIZE_FIELD = 0x200000;

/** Non-pattern header size; pattern blocks start here. */
const PATTERN_BASE = 704;
/** One pattern = 64 rows x 4 channels x 4 bytes. */
const PATTERN_SIZE = 1024;
const ROWS_PER_PATTERN = 64;
const NUM_CHANNELS = 4;
/** Restart position word, 1-based: the entry the song goes on from after the last one. */
const RESTART_OFFSET = 0x1ba;
/** Order-list count byte (positions in the song). */
const ORDER_COUNT_OFFSET = 445;
/** Order list: entry i pattern = byte[ORDER_LIST_OFFSET + 2*i] >> 2. */
const ORDER_LIST_OFFSET = 448;

// ── Binary helpers ─────────────────────────────────────────────────────────

function u32BE(buf: Uint8Array, off: number): number {
  return (
    ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0
  );
}

// ── Format detection ───────────────────────────────────────────────────────

/**
 * Return true if the buffer is a Tomy Tracker module.
 *
 * Detection mirrors DTP_Check2 from Tomy Tracker_v2.asm.
 */
export function isTomyTrackerFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  const buf = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (buf.length < MIN_FILE_SIZE) return false;

  const d1 = u32BE(buf, 0);
  const d2 = u32BE(buf, 4);

  // D1: must be >= 1, <= MAX_SIZE_FIELD, and even (bit 0 clear)
  if (d1 < 1 || d1 > MAX_SIZE_FIELD) return false;
  if (d1 & 1) return false;

  // D2 must not exceed D1 (bhi check) and must be even
  // ASM uses "bhi fault" (branch if higher unsigned), so D2 <= D1 is valid
  if (d2 > d1) return false;
  if (d2 & 1) return false;

  // Pattern data size must be >= 0 and divisible by 1024
  if (d2 < 704) return false;
  if ((d2 - 704) % 1024 !== 0) return false;

  return true;
}

// ── Main parser ─────────────────────────────────────────────────────────────

/**
 * Parse a Tomy Tracker module file into a TrackerSong.
 *
 * Extracts pattern count from the binary header.
 * Actual audio playback is always delegated to UADE.
 *
 * @param buffer   Raw file bytes (ArrayBuffer)
 * @param filename Original filename (used to derive the module name)
 */
/** Instrument record `i` and its sample (tomytracker.c tmy_instrument_pcm); null for a record without a sound. */
function readInstrument(b: Uint8Array, i: number): InstrumentConfig | null {
  const record = 8 + i * 14;
  const word = (o: number): number => (b[record + o] << 8) | b[record + o + 1];
  const start = u32BE(b, record + 2), loopStart = u32BE(b, record + 8) - start, loopBytes = word(12) * 2;
  const from = u32BE(b, 4) + start;
  const pcm = b.slice(from, from + word(6) * 2);
  if (pcm.length === 0) return null;
  const loops = loopBytes > 2 && loopStart >= 0 && loopStart + loopBytes <= pcm.length;
  return createSamplerInstrument(i + 1, '', pcm, Math.min(64, word(0)), AMIGA_RATE_AT_C2,
    loops ? loopStart : 0, loops ? loopStart + loopBytes : 0);
}

export function parseTomyTrackerFile(buffer: ArrayBuffer, filename: string): TrackerSong {
  const buf = new Uint8Array(buffer);

  if (!isTomyTrackerFormat(buf)) {
    throw new Error('Not a Tomy Tracker module');
  }

  // ── Module name from filename ─────────────────────────────────────────────

  const baseName = filename.split('/').pop() ?? filename;
  // Strip "SG." prefix (case-insensitive)
  const moduleName = baseName.replace(/^sg\./i, '') || baseName;

  // ── Pattern count from the D2 pattern-section size ────────────────────────

  const d2 = u32BE(buf, 4);
  const patternCount = (d2 - PATTERN_BASE) / PATTERN_SIZE;

  // ── Order list (song positions) ──────────────────────────────────────────
  // Entry i's pattern number = byte[ORDER_LIST_OFFSET + 2*i] >> 2 (odd bytes are 0).
  const orderCount = buf[ORDER_COUNT_OFFSET] ?? 0;
  const songPositions: number[] = [];
  for (let i = 0; i < orderCount; i++) {
    const off = ORDER_LIST_OFFSET + i * 2;
    const pat = off < buf.length ? (buf[off] >> 2) : 0;
    songPositions.push(pat < patternCount ? pat : 0);
  }
  if (songPositions.length === 0) songPositions.push(0);

  const restart = (buf[RESTART_OFFSET] << 8) | buf[RESTART_OFFSET + 1];

  // ── Instruments ───────────────────────────────────────────────────────────

  const instruments: InstrumentConfig[] = Array.from(
    { length: MAX_SAMPLES },
    (_, i) =>
      readInstrument(buf, i) ??
      ({
        id: i + 1,
        name: '',
        type: 'synth' as const,
        synthType: 'Synth' as const,
        effects: [],
        volume: 0,
        pan: 0,
      }) as InstrumentConfig,
  );

  // ── Decode every pattern block from the pattern data ─────────────────────
  const patterns = Array.from({ length: Math.max(1, patternCount) }, (_, p) => {
    const base = PATTERN_BASE + p * PATTERN_SIZE;
    const channels = Array.from({ length: NUM_CHANNELS }, (_, ch) => {
      const rows: TrackerCell[] = Array.from({ length: ROWS_PER_PATTERN }, (_, row) => {
        const cellOff = base + row * NUM_CHANNELS * TOMY_BYTES_PER_CELL + ch * TOMY_BYTES_PER_CELL;
        return decodeTomyCell(buf.subarray(cellOff, cellOff + TOMY_BYTES_PER_CELL));
      });
      return {
        id: `channel-${ch}`,
        name: `Channel ${ch + 1}`,
        muted: false,
        solo: false,
        collapsed: false,
        volume: 100,
        pan: ch === 0 || ch === 3 ? -50 : 50,
        instrumentId: null,
        color: null,
        rows,
      };
    });
    return {
      id: `pattern-${p}`,
      name: `Pattern ${p}`,
      length: ROWS_PER_PATTERN,
      channels,
      importMetadata: {
        sourceFormat: 'MOD' as const,
        sourceFile: filename,
        importedAt: new Date().toISOString(),
        originalChannelCount: NUM_CHANNELS,
        originalPatternCount: patternCount || 1,
        originalInstrumentCount: 0,
      },
    };
  });

  const nameSuffix = patternCount > 0 ? ` (${patternCount} patt)` : '';

  return {
    name: `${moduleName} [TomyTracker]${nameSuffix}`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions,
    songLength: songPositions.length,
    restartPosition: restart >= 1 && restart <= songPositions.length ? restart - 1 : 0,
    numChannels: NUM_CHANNELS,
    initialSpeed: 6,
    initialBPM: 125,
    linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    uadePatternLayout: {
      formatId: 'tomyTracker',
      patternDataFileOffset: PATTERN_BASE,
      bytesPerCell: TOMY_BYTES_PER_CELL,
      rowsPerPattern: ROWS_PER_PATTERN,
      numChannels: NUM_CHANNELS,
      numPatterns: patternCount || 1,
      moduleSize: buffer.byteLength,
      encodeOverStored: true,
      encodeCell: (cell, stored) => encodeTomyCell(cell, stored),
      decodeCell: decodeTomyCell,
      effectPatches: (p, row, ch, cell) => {
        const at = PATTERN_BASE + p * PATTERN_SIZE + (row * NUM_CHANNELS + ch) * TOMY_BYTES_PER_CELL;
        const refusal = tomyCellRefusal(cell, buf, at);
        const bytes = refusal ? [] : Array.from(encodeTomyCell(cell, buf.subarray(at, at + TOMY_BYTES_PER_CELL)));
        return { patches: bytes.map((v, i): [number, number] => [at + i, v]), noteUnchanged: true, refusal };
      },
    } as UADEPatternLayout,
  };
}
