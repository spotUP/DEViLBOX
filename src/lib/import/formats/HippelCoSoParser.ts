/**
 * HippelCoSoParser.ts — Jochen Hippel CoSo format parser
 *
 * Parses the "COSO" (Cosmetic Synthesizer) variant of Jochen Hippel's music
 * system, as documented in FlodJS JHPlayer.js by Christian Corti (Neoart).
 *
 * File format overview (COSO variant):
 *   [0..3]   "COSO" magic identifier
 *   [4..7]   frqseqs offset (uint32 BE, relative to file start)
 *   [8..11]  volseqs offset
 *   [12..15] patterns offset
 *   [16..19] tracks offset
 *   [20..23] songsData offset
 *   [24..27] headers offset
 *   [28..31] samplesData offset
 *
 * Each volseq header (at volseqs offset + index*2, dereferenced):
 *   [0]   volSpeed  (uint8)
 *   [1]   frqseq index (signed int8) — index into frqseqs table
 *   [2]   vibSpeed  (signed int8)
 *   [3]   vibDepth  (signed int8)
 *   [4]   vibDelay  (uint8)
 *   [5..] vseq data (signed int8 values until sentinel)
 *
 * Each frqseq (at frqseqs offset + index*2, dereferenced):
 *   Raw signed int8 sequence bytes; special codes -32/-31/-24.
 *
 * Songs (at songsData, each 6 bytes):
 *   [0..1] pointer (uint16: first track index)
 *   [2..3] length  (uint16: last track index)
 *   [4..5] speed   (uint16)
 *
 * Tracks (at tracks offset, each 12 bytes, one row per song step):
 *   4 × 3 bytes per channel: [patternIndex, transpose, volTransp]
 *   For COSO variant 4+: high byte can encode track commands.
 *
 * Patterns (at patterns offset): pairs of uint16 pointers into the file.
 *
 * Pattern data:
 *   [0]  note byte (signed): -1=next track step, -2/-3=repeat/loop,
 *         ≥0=note, with info byte following
 *   If note ≥ 0: [1] info byte, [maybe] infoPrev byte
 *   info & 31 = volseq index
 *
 * This parser extracts a simplified but faithful representation:
 *   - Each voice/instrument gets one HippelCoSoSynth entry
 *   - fseq and vseq data extracted verbatim from the file
 *   - Patterns converted to TrackerCells with note + instrument
 *
 * Reference: FlodJS JHPlayer.js by Christian Corti, Neoart Costa Rica (2012)
 */

import { songNameFromFilename } from '../songNameFromFilename';
import { HC_FX } from './commandStreamEffectGlyphs';
import { addCellEffect } from './cellEffectSlots';
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { Pattern, TrackerCell, InstrumentConfig } from '@/types';
import type { HippelCoSoConfig, HippelCoSoSampleData, HippelCoSoSampleEntry, UADEChipRamInfo } from '@/types/instrument';
import type { UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { fileSubsongsField, chooseFileSubsong, fileSubsongFormatByKey, type FileSubsongs } from '../fileSubsongs';
import { hippelCoSoEncoder } from '@/engine/uade/encoders/HippelCoSoEncoder';
import type { HippelCellSpan, HippelCellSpans } from '@/engine/hippel/hippelCellSpans';

// ── Binary read helpers ─────────────────────────────────────────────────────

function u8(buf: Uint8Array, off: number): number {
  return buf[off] & 0xFF;
}

function s8(buf: Uint8Array, off: number): number {
  const v = buf[off] & 0xFF;
  return v < 128 ? v : v - 256;
}

function u16BE(buf: Uint8Array, off: number): number {
  return ((buf[off] & 0xFF) << 8) | (buf[off + 1] & 0xFF);
}

function u32BE(buf: Uint8Array, off: number): number {
  return ((buf[off] & 0xFF) * 0x1000000) +
         ((buf[off + 1] & 0xFF) << 16) +
         ((buf[off + 2] & 0xFF) << 8) +
          (buf[off + 3] & 0xFF);
}

function readString(buf: Uint8Array, off: number, len: number): string {
  let s = '';
  for (let i = 0; i < len; i++) {
    const c = buf[off + i];
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

// ── Amiga period table (from JHPlayer.js PERIODS[84]) ───────────────────────

const PERIODS: number[] = [
  1712,1616,1524,1440,1356,1280,1208,1140,1076,1016,
   960, 906, 856, 808, 762, 720, 678, 640, 604, 570,
   538, 508, 480, 453, 428, 404, 381, 360, 339, 320,
   302, 285, 269, 254, 240, 226, 214, 202, 190, 180,
   170, 160, 151, 143, 135, 127, 120, 113, 113, 113,
   113, 113, 113, 113, 113, 113, 113, 113, 113, 113,
  3424,3232,3048,2880,2712,2560,2416,2280,2152,2032,
  1920,1812,6848,6464,6096,5760,5424,5120,4832,4560,
  4304,4064,3840,3624,
];

// Standard ProTracker periods for note mapping
const PT_PERIODS: number[] = [
  856, 808, 762, 720, 678, 640, 604, 570, 538, 508, 480, 453,
  428, 404, 381, 360, 339, 320, 302, 285, 269, 254, 240, 226,
  214, 202, 190, 180, 170, 160, 151, 143, 135, 127, 120, 113,
  107, 101,  95,  90,  85,  80,  76,  72,  68,  64,  60,  57,
];

/**
 * Map a CoSo note index (0-83) to an XM note number (1-96).
 * CoSo note 0 → PERIODS[0] = 1712 Hz (very low, sub C-1).
 * CoSo note 12 → PERIODS[12] = 856 = C-1 = XM note 13.
 */
export function cosoNoteToXM(cosoNote: number, trackTranspose: number): number {
  const idx = cosoNote + trackTranspose;
  const clampedIdx = Math.max(0, Math.min(83, idx));
  const period = PERIODS[clampedIdx];
  if (!period || period <= 0) return 0;

  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < PT_PERIODS.length; i++) {
    const d = Math.abs(PT_PERIODS[i] - period);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  const xmNote = bestIdx + 13; // PT_PERIODS[0] = C-1 = XM note 13
  return Math.max(1, Math.min(96, xmNote));
}

// ── Format detection ─────────────────────────────────────────────────────────


/**
 * The CoSo layout of a song that holds no module (the New Song wizard's system
 * preset path): it names the format (formatId) so the native export router
 * reaches the CoSo serializer, and holds no file patterns. The one id literal
 * the parser's own layout (parseHippelCoSoFile) uses.
 */
export function emptyHippelCoSoLayout(): UADEVariablePatternLayout {
  return {
    formatId: 'hippelCoSo',
    numChannels: 4,
    numFilePatterns: 0,
    rowsPerPattern: COSO_ROWS_PER_STEP,
    moduleSize: 0,
    encoder: hippelCoSoEncoder,
    filePatternAddrs: [],
    filePatternSizes: [],
    trackMap: [],
    blockRows: [],
  };
}
/**
 * Detect whether the buffer contains a Jochen Hippel CoSo module.
 * JHPlayer.js reads "COSO" at position 0 of the stream.
 */
export function isHippelCoSoFormat(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 32) return false;
  const buf = new Uint8Array(buffer);
  return buf[0] === 0x43 && buf[1] === 0x4F && buf[2] === 0x53 && buf[3] === 0x4F; // "COSO"
}

// ── Sequence extraction helpers ─────────────────────────────────────────────

/**
 * Extract a frequency sequence starting at `offset` in the buffer.
 * Reads whole commands until the end (E1) or loop (E0) command, or end of buffer.
 * Returns at most `maxLen` bytes.
 */
function extractFseq(buf: Uint8Array, offset: number, maxLen = 256): number[] {
  const result: number[] = [];
  let pos = offset;
  while (result.length < maxLen && pos < buf.length) {
    const b = buf[pos];
    // A command is its byte plus arguments; reading it whole keeps an argument
    // that happens to be 0xE1 from ending the sequence early. E1 (end) and E0
    // (loop back) are the last thing the player reads.
    const n = cosoSndSeqCommandLen(b);
    for (let k = 0; k < n && pos + k < buf.length && result.length < maxLen; k++) result.push(s8(buf, pos + k));
    pos += n;
    if (b === 0xE1 || b === 0xE0) break;
  }
  /* If empty or only an end marker, provide a default single-note fseq */
  if (result.length === 0) result.push(0, -31);
  return result;
}

/**
 * Bytes one sound-modulation (fseq) entry takes in the player (libtfmxaudiodecoder
 * TFMX_sndSeq_E0..EA, COSO variant): a transpose/pitch byte is one; E0 loop,
 * E2 set wave, E4 new wave, E7 set wave if different, E8 sustain and EA take one
 * argument, E3 two, E9 two, E6 five, E5 eight, E1 none.
 */
export function cosoSndSeqCommandLen(b: number): number {
  if (b < 0xE0) return 1;
  switch (b) {
    case 0xE0: case 0xE2: case 0xE4: case 0xE7: case 0xE8: case 0xEA: return 2;
    case 0xE3: case 0xE9: return 3;
    case 0xE5: return 9;
    case 0xE6: return 6;
    default: return 1;
  }
}

/** The sample numbers a sound-modulation sequence switches to (E2, E4, E5, E7 argument 0). */
export function cosoSndSeqSampleRefs(fseq: readonly number[]): number[] {
  const refs = new Set<number>();
  for (let pos = 0; pos < fseq.length;) {
    const b = fseq[pos] & 0xFF;
    if ((b === 0xE2 || b === 0xE4 || b === 0xE5 || b === 0xE7) && pos + 1 < fseq.length) refs.add(fseq[pos + 1] & 0xFF);
    if (b === 0xE1) break;
    pos += cosoSndSeqCommandLen(b);
  }
  return [...refs].sort((a, b) => a - b);
}

/**
 * Extract a volume sequence starting at `offset` in the buffer.
 * Reads until end marker (-31..-25 range).
 * Returns at most `maxLen` bytes.
 */
function extractVseq(buf: Uint8Array, offset: number, maxLen = 128): number[] {
  const result: number[] = [];
  for (let i = 0; i < maxLen; i++) {
    const pos = offset + i;
    if (pos >= buf.length) break;
    const v = s8(buf, pos);
    result.push(v);
    /* -31 through -25 are end/stop sentinels */
    if (v >= -31 && v <= -25) break;
  }
  if (result.length === 0) result.push(32, -31);
  return result;
}

/**
 * Length in bytes of one CoSo pattern-stream command at `pos` (see the pattern
 * grammar in the decode loop below):
 *   note (0x00-0xFC): 2, or 3 when the info byte has any of bits 5-7 set (infoPrev).
 *                     0x80-0xFC is a note without an instrument trigger (hippel.c
 *                     step_voice: every byte below FD is note + info; bit 7 only
 *                     skips start_instrument).
 *   -1 (0xFF)       : 1  (end-of-pattern terminator)
 *   -2 / -3         : 2  (speed / speed-and-wait command + param)
 */
function cosoCommandLen(buf: Uint8Array, pos: number): number {
  const v = s8(buf, pos);
  if (v === -1) return 1;
  if (v === -2 || v === -3) return 2;
  const info = pos + 1 < buf.length ? u8(buf, pos + 1) : 0;
  return (info & 0xE0) !== 0 ? 3 : 2;
}

/**
 * Decode one CoSo pattern block [addr, addr+size) into carrier-bearing cells —
 * one cell per stream command, each holding that command's exact source bytes
 * (cutoff=len, period=b0, pan=b1, resonance=b2). These are the byte-exact source
 * of truth for `hippelCoSoEncoder.encodePattern`; the display grid is decoded
 * separately (and is carrier-less, so it is free to be edited). Every byte in the
 * window is covered — a command that would overrun `size` is clamped so the
 * concatenated carriers reproduce the block byte-for-byte.
 */
function decodeCoSoBlock(buf: Uint8Array, addr: number, size: number): TrackerCell[] {
  const rows: TrackerCell[] = [];
  const end = Math.min(buf.length, addr + size);
  let pos = addr;
  let guard = 0;
  while (pos < end && guard++ < 8192) {
    let len = cosoCommandLen(buf, pos);
    if (pos + len > end) len = end - pos; // clamp to the block window
    const cell: TrackerCell = {
      note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
      cutoff: len,
      period: buf[pos] & 0xFF,
    };
    if (len >= 2) cell.pan = buf[pos + 1] & 0xFF;
    if (len >= 3) cell.resonance = buf[pos + 2] & 0xFF;
    rows.push(cell);
    pos += len;
  }
  return rows;
}

// ── Main parser ──────────────────────────────────────────────────────────────

/**
 * Parse a Jochen Hippel CoSo (.hipc, .soc) file into a TrackerSong.
 * Returns format 'MOD' so it's fully editable in the tracker.
 *
 * @param moduleBase - Chip RAM address where the module binary starts (0 if unknown).
 *                     HippelCoSo is a compiled Amiga binary; pass the address returned by
 *                     UADEEngine.scanMemoryForMagic so the UADEChipEditor can resolve it.
 */
export async function parseHippelCoSoFile(
  buffer: ArrayBuffer,
  filename: string,
  moduleBase = 0,
  /** The subsong the grid is built from (0-based); absent, the first the module has a song for. */
  subsong?: number,
): Promise<TrackerSong> {
  const buf = new Uint8Array(buffer);

  if (buf.length < 32) {
    throw new Error('File too small to be a Jochen Hippel CoSo module');
  }

  // Verify magic
  const magic = readString(buf, 0, 4);
  if (magic !== 'COSO') {
    throw new Error(`Not a CoSo file: magic="${magic}"`);
  }

  // ── Read COSO header offsets (all uint32 BE, as per JHPlayer.js) ──────────
  const frqseqsOff  = u32BE(buf, 4);
  const volseqsOff  = u32BE(buf, 8);
  const patternsOff = u32BE(buf, 12);
  const tracksOff   = u32BE(buf, 16);
  const songsOff    = u32BE(buf, 20);
  const headersOff  = u32BE(buf, 24);
  const samplesDataOff = buf.length >= 32 ? u32BE(buf, 28) : buf.length;

  // ── Determine number of songs and samples ──────────────────────────────────
  // lastSong = (headers - songsData) / 6
  const numSongs = Math.max(1, Math.floor((headersOff - songsOff) / 6));

  // ── Parse sample bank (COSO variant: 10-byte headers) ─────────────────────
  // Per FlodJS JHPlayer.js:
  //   len = ((samplesData - headers) / 10) - 1;
  // Each COSO header is 10 bytes: pointer(u32 BE), length*2(u16 BE),
  // loopPtr(u16 BE), repeat*2(u16 BE). No name, no volume.
  const sampleBank: HippelCoSoSampleEntry[] = [];
  if (samplesDataOff > headersOff && headersOff > 0 && headersOff + 10 <= buf.length) {
    const rawCount = Math.floor((samplesDataOff - headersOff) / 10) - 1;
    const numSamples = Math.max(0, Math.min(128, rawCount));
    for (let i = 0; i < numSamples; i++) {
      const base = headersOff + i * 10;
      if (base + 10 > buf.length) break;
      const pointer      = u32BE(buf, base);
      const length       = u16BE(buf, base + 4) << 1;
      const loopStart    = u16BE(buf, base + 6);
      const repeatLength = u16BE(buf, base + 8) << 1;
      sampleBank.push({
        index: i,
        pointer,
        length,
        loopStart,
        repeatLength,
      });
    }
  }

  // ── Parse songs ───────────────────────────────────────────────────────────
  const songs = readCoSoSongs(buf, numSongs, songsOff, tracksOff);
  const tunes = await chooseFileSubsong(fileSubsongFormatByKey('hippelCoso')!, buffer, filename, subsong)
    .catch((): FileSubsongs => ({ count: 1, current: 0, fileName: filename }));
  const tune = tunes.current < songs.length ? tunes.current : 0;
  const song = songs[tune];

  // ── Parse volseqs to extract instruments ─────────────────────────────────
  // The volseqs table contains uint16 offsets (absolute positions in file).
  // We enumerate until we hit the patterns area.
  // Maximum instruments: (patterns - volseqs) / 2 entries, but cap at 32.
  const maxVolseqs = Math.min(32, Math.floor((patternsOff - volseqsOff) / 2));
  const instruments: InstrumentConfig[] = [];

  // ── First pass: collect every sequence body file offset so we can compute
  //   per-sequence byte budgets (next-body-offset minus this-body-offset).
  //   Sequence bodies are not stored in any particular order — use a sorted
  //   list of unique offsets and look up each entry's "next" boundary.
  // -------------------------------------------------------------------------
  const seqBodyOffsets = new Set<number>();
  for (let i = 0; i < maxVolseqs; i++) {
    const ptrOff = volseqsOff + i * 2;
    if (ptrOff + 2 > buf.length) break;
    const vsqOff = u16BE(buf, ptrOff);
    if (vsqOff === 0 || vsqOff >= buf.length) break;
    if (vsqOff + 5 >= buf.length) break;

    /* vseq body sits 5 bytes into the volseq header */
    seqBodyOffsets.add(vsqOff + 5);

    const fseqIdx = s8(buf, vsqOff + 1);
    if (fseqIdx !== -128 && fseqIdx >= 0) {
      const fseqPtrOff = frqseqsOff + fseqIdx * 2;
      if (fseqPtrOff + 2 <= buf.length) {
        const fseqDataOff = u16BE(buf, fseqPtrOff);
        if (fseqDataOff > 0 && fseqDataOff < buf.length) {
          seqBodyOffsets.add(fseqDataOff);
        }
      }
    }
  }
  const sortedBodyOffsets = Array.from(seqBodyOffsets).sort((a, b) => a - b);

  /** Returns the byte budget for a sequence body starting at `off`:
   *  the gap between `off` and the next body in the sorted list, or
   *  end-of-file if `off` is the last one. */
  function bodyBudget(off: number): number {
    const idx = sortedBodyOffsets.indexOf(off);
    if (idx < 0) return 0;
    const next = idx < sortedBodyOffsets.length - 1
      ? sortedBodyOffsets[idx + 1]
      : buf.length;
    return Math.max(0, next - off);
  }

  for (let i = 0; i < maxVolseqs; i++) {
    const ptrOff = volseqsOff + i * 2;
    if (ptrOff + 2 > buf.length) break;
    const vsqOff = u16BE(buf, ptrOff);
    if (vsqOff === 0 || vsqOff >= buf.length) break;

    // volseq header at vsqOff:
    // [0] volSpeed
    // [1] fseqIdx (signed)
    // [2] vibSpeed (signed)
    // [3] vibDepth (signed → use as uint for depth)
    // [4] vibDelay (uint)
    // [5..] vseq data
    if (vsqOff + 5 >= buf.length) break;

    const volSpeed = u8(buf, vsqOff);
    const fseqIdx  = s8(buf, vsqOff + 1);
    const vibSpeed = s8(buf, vsqOff + 2);
    const vibDepth = u8(buf, vsqOff + 3); // the player reads it unsigned (vibAmpl is a ubyte)
    const vibDelay = u8(buf, vsqOff + 4);

    // Extract vseq starting at vsqOff + 5
    const vseq = extractVseq(buf, vsqOff + 5);

    // Resolve fseq: if fseqIdx is -128, no fseq (just hold base note)
    let fseq: number[] = [0, -31];
    let resolvedFseqDataOff = -1;
    if (fseqIdx !== -128 && fseqIdx >= 0) {
      const fseqPtrOff = frqseqsOff + fseqIdx * 2;
      if (fseqPtrOff + 2 <= buf.length) {
        const fseqDataOff = u16BE(buf, fseqPtrOff);
        if (fseqDataOff > 0 && fseqDataOff < buf.length) {
          fseq = extractFseq(buf, fseqDataOff);
          resolvedFseqDataOff = fseqDataOff;
        }
      }
    }

    // The PCM of the samples this instrument's sound sequence switches to: a
    // keyboard note is played by the player itself, which needs the sample bytes.
    const samples: HippelCoSoSampleData[] = cosoSndSeqSampleRefs(fseq)
      .filter((n) => n < sampleBank.length)
      .map((n) => {
        const e = sampleBank[n];
        const start = samplesDataOff + e.pointer;
        const need = Math.max(e.length, e.loopStart + e.repeatLength) + 2;
        return {
          index: n,
          length: e.length,
          loopStart: e.loopStart,
          repeatLength: e.repeatLength,
          pcm: Array.from(buf.subarray(Math.min(start, buf.length), Math.min(start + need, buf.length))),
        };
      });

    const hcConfig: HippelCoSoConfig = {
      samples,
      fseq,
      vseq,
      volSpeed: Math.max(1, volSpeed),
      vibSpeed,
      vibDepth,
      vibDelay,
      sampleBank,
    };

    // vsqOff is a file-relative byte offset to this instrument's volseq header (5 bytes)
    // followed by variable-length vseq data. We record it as instrBase so the UADEChipEditor
    // can write scalar params back to chip RAM. instrSize covers the 5-byte fixed header only;
    // vseq/fseq sequences are variable-length and not written back individually.
    const vseqBodyFileOff = vsqOff + 5;
    const vseqBodyMaxLen = bodyBudget(vseqBodyFileOff);
    const fseqBodyMaxLen = resolvedFseqDataOff >= 0 ? bodyBudget(resolvedFseqDataOff) : 0;

    const chipRam: UADEChipRamInfo = {
      moduleBase,
      moduleSize: buffer.byteLength,
      instrBase: moduleBase + vsqOff,
      instrSize: 5,
      sections: {
        volseqTable: moduleBase + volseqsOff,
        frqseqTable: moduleBase + frqseqsOff,
        patternsTable: moduleBase + patternsOff,
        tracksData: moduleBase + tracksOff,
        songsData: moduleBase + songsOff,
        headersData: moduleBase + headersOff,
        /* Variable-length sequence body addresses + per-body byte budgets.
         * Used by HippelCoSoControls to write fseq/vseq edits back to chip RAM.
         * fseqBodyAddr is -1 (encoded as 0xFFFFFFFF below) when this instrument
         * has no resolvable fseq (fseqIdx === -128 or out of range). */
        vseqBodyAddr: moduleBase + vseqBodyFileOff,
        vseqBodyMaxLen,
        fseqBodyAddr: resolvedFseqDataOff >= 0 ? (moduleBase + resolvedFseqDataOff) : 0xFFFFFFFF,
        fseqBodyMaxLen,
      },
    };

    instruments.push({
      id: i + 1,
      name: `CoSo ${i + 1}`,
      type: 'synth' as const,
      synthType: 'HippelCoSoSynth' as const,
      hippelCoso: hcConfig,
      uadeChipRam: chipRam,
      effects: [],
      volume: -6,
      pan: 0,
    } as InstrumentConfig);
  }

  // Ensure at least one instrument
  if (instruments.length === 0) {
    instruments.push({
      id: 1,
      name: 'CoSo 1',
      type: 'synth' as const,
      synthType: 'HippelCoSoSynth' as const,
      hippelCoso: {
        fseq: [0, -31],
        vseq: [32, -31],
        volSpeed: 1,
        vibSpeed: 0,
        vibDepth: 0,
        vibDelay: 0,
        sampleBank,
      },
      effects: [],
      volume: -6,
      pan: 0,
    } as InstrumentConfig);
  }

  // ── Parse patterns ────────────────────────────────────────────────────────
  // Patterns are stored as uint16 offsets in a table at patternsOff.
  // Each pattern is a sequence of pattern bytes (variable length).
  // For COSO: patterns[i] = uint16 absolute offset → pattern byte sequence.

  // ── Build TrackerSong patterns from song steps ────────────────────────────
  // Each song step is 12 bytes (4 channels × 3 bytes).
  // Channel bytes: [patternIndex, trackTranspose, volTranspose]
  //
  // For each song step, we scan the referenced pattern for one "row" of notes
  // to place into a TrackerSong pattern row.
  //
  // CoSo patterns are variable-length sequences; we extract all note events
  // from each pattern and distribute them across rows.

  const trackerPatterns: Pattern[] = [];
  const songStepCount = Math.floor(song.length / 12);

  // One TrackerSong pattern per song position, as long as the position lasts in replayer steps (one row per step).
  const ROWS_PER_PATTERN = COSO_ROWS_PER_STEP;

  // One grid (and the byte span behind every cell) from the file's own steps.
  const grid = decodeCoSoGrid(buf, patternsOff, song.pointer, songStepCount, instruments.length);
  for (let stepIdx = 0; stepIdx < songStepCount; stepIdx++) {
    const channelRows = grid.rows[stepIdx];

    trackerPatterns.push({
      id: `pattern-${stepIdx}`,
      name: `Pattern ${stepIdx}`,
      length: channelRows[0].length,
      channels: channelRows.map((rows, ch) => ({
        id: `channel-${ch}`,
        name: `Channel ${ch + 1}`,
        muted: false,
        solo: false,
        collapsed: false,
        volume: 100,
        pan: (ch === 0 || ch === 3) ? -50 : 50, // Amiga LRRL panning
        instrumentId: null,
        color: null,
        rows,
      })),
      importMetadata: {
        sourceFormat: 'MOD' as const,
        sourceFile: filename,
        importedAt: new Date().toISOString(),
        originalChannelCount: 4,
        originalPatternCount: songStepCount,
        originalInstrumentCount: instruments.length,
      },
    });
  }

  // Ensure at least one pattern
  if (trackerPatterns.length === 0) {
    trackerPatterns.push(createEmptyPattern(filename, instruments.length));
  }

  // ── Build variable-length layout for encoder wiring ──────────────────────
  // Scan all song steps to find highest referenced pattern index
  let maxPatIdx = 0;
  const trackMap: number[][] = [];
  for (let stepIdx = 0; stepIdx < songStepCount; stepIdx++) {
    const stepBase = song.pointer + stepIdx * 12;
    const chPats: number[] = [];
    for (let ch = 0; ch < 4; ch++) {
      const chBase = stepBase + ch * 3;
      const patIdx = chBase + 3 <= buf.length ? u8(buf, chBase) : 0;
      if (patIdx > maxPatIdx) maxPatIdx = patIdx;
      chPats.push(patIdx);
    }
    trackMap.push(chPats);
  }

  // Read pattern pointer table and compute per-pattern addresses + sizes
  const numFilePatterns = maxPatIdx + 1;
  const filePatternAddrs: number[] = [];
  const filePatternSizes: number[] = [];

  // Collect all pattern data offsets then sort to determine sizes
  const patOffs: { idx: number; off: number }[] = [];
  for (let i = 0; i < numFilePatterns; i++) {
    const ptrOff = patternsOff + i * 2;
    const dataOff = ptrOff + 2 <= buf.length ? u16BE(buf, ptrOff) : 0;
    patOffs.push({ idx: i, off: dataOff });
  }
  // Sort by offset to find boundaries (patterns may not be stored in order)
  const sorted = [...patOffs].sort((a, b) => a.off - b.off);
  // End boundary: tracksOff or end of file
  const patDataEnd = tracksOff > 0 ? tracksOff : buf.length;

  for (let i = 0; i < numFilePatterns; i++) {
    const off = patOffs[i].off;
    filePatternAddrs.push(off);
    // Find next higher offset to compute size
    const sortedIdx = sorted.findIndex(s => s.idx === i);
    const nextOff = sortedIdx < sorted.length - 1 ? sorted[sortedIdx + 1].off : patDataEnd;
    filePatternSizes.push(Math.max(0, nextOff - off));
  }

  // Byte-exact carrier rows per file-pattern: the CoSo pattern block is a variable
  // command stream, so the editable display grid cannot losslessly reproduce it.
  // decodeCoSoBlock captures each block's exact bytes; the encoder concatenates
  // them to round-trip the file verbatim. (Display cells stay carrier-less and
  // editable; edits export via buildCoSoFile, not this encoder.)
  const blockRows: TrackerCell[][] = [];
  for (let i = 0; i < numFilePatterns; i++) {
    blockRows.push(decodeCoSoBlock(buf, filePatternAddrs[i], filePatternSizes[i]));
  }

  const variableLayout: UADEVariablePatternLayout = {
    formatId: 'hippelCoSo',
    numChannels: 4,
    numFilePatterns,
    rowsPerPattern: ROWS_PER_PATTERN,
    moduleSize: buf.length,
    encoder: hippelCoSoEncoder,
    filePatternAddrs,
    filePatternSizes,
    trackMap,
    blockRows,
  };

  const moduleName = songNameFromFilename(filename);
  // One grid row is one replayer step of song.speed vblanks at 50 Hz. With BPM 125 a tracker tick is 20 ms, so a row
  // of `initialSpeed` ticks lasts song.speed vblanks when initialSpeed = song.speed.
  const stepSpeed = Math.max(1, Math.min(31, song.speed || 6));

  return {
    name: `${moduleName} [Hippel CoSo]`,
    format: 'MOD' as TrackerFormat,
    patterns: trackerPatterns,
    instruments,
    songPositions: trackerPatterns.map((_, i) => i),
    songLength: trackerPatterns.length,
    restartPosition: 0,
    numChannels: 4,
    initialSpeed: stepSpeed,
    initialBPM: 125,
    linearPeriods: false,
    hippelFileData: buffer.slice(0),
    uadeVariableLayout: variableLayout,
    ...fileSubsongsField({ ...tunes, current: tune }),
  };
}

interface CoSoSong {
  pointer: number;  // absolute byte offset into tracks area
  length: number;   // number of track bytes
  speed: number;
}

/**
 * The subsongs of a CoSo module: the songs of the table from the first, up to the first that has
 * no steps (the table ends in a one-step dummy). The decoder numbers a subsong by its table slot,
 * so a tune's number is its slot.
 */
export function cosoSubsongCount(buf: Uint8Array): number {
  if (buf.length < 28) return 0;
  const songsOff = u32BE(buf, 20);
  const headersOff = u32BE(buf, 24);
  const n = Math.max(1, Math.floor((headersOff - songsOff) / 6));
  let usable = 0;
  for (let i = 0; i < n; i++) {
    const base = songsOff + i * 6;
    if (base + 6 > buf.length) break;
    if ((u16BE(buf, base + 2) - u16BE(buf, base) + 1) * 12 <= 12) break;
    usable++;
  }
  return Math.max(1, usable);
}

/** Does subsong `tune` of a CoSo module start a note? Decided on the steps the decoder reads. */
export function cosoTuneHasNotes(buf: Uint8Array, tune: number): boolean {
  const patternsOff = u32BE(buf, 12);
  const tracksOff = u32BE(buf, 16);
  const songsOff = u32BE(buf, 20);
  const headersOff = u32BE(buf, 24);
  const songs = readCoSoSongs(buf, Math.max(1, Math.floor((headersOff - songsOff) / 6)), songsOff, tracksOff);
  const song = songs[tune];
  if (!song || tune >= cosoSubsongCount(buf)) return false;
  // Instrument 0 for a volume sequence past the last: only the notes are asked about here.
  const grid = decodeCoSoGrid(buf, patternsOff, song.pointer, Math.floor(song.length / 12), 0);
  return grid.rows.some((step) => step.some((voice) => voice.some((cell) => cell.note > 0)));
}

/** The subsong table; a module with none gets one minimal song. */
function readCoSoSongs(buf: Uint8Array, numSongs: number, songsOff: number, tracksOff: number): CoSoSong[] {
  const songs: CoSoSong[] = [];
  for (let i = 0; i < numSongs; i++) {
    const base = songsOff + i * 6;
    if (base + 6 > buf.length) break;
    let pointer = u16BE(buf, base);
    const endPtr = u16BE(buf, base + 2);
    const speed  = u16BE(buf, base + 4);
    const length = (endPtr - pointer + 1) * 12;
    pointer = pointer * 12 + tracksOff;
    if (length > 12) {
      songs.push({ pointer, length, speed });
    }
  }
  if (songs.length === 0) {
    // Fallback: create one minimal song using the entire tracks area
    songs.push({ pointer: tracksOff, length: 12, speed: 6 });
  }
  return songs;
}

/**
 * The byte span behind every grid cell of a CoSo module, as the parser lays
 * the grid out (subsong 0). `instrumentCount` is the parsed song's, since a
 * cell shows instrument 0 for a volume sequence past the last instrument.
 */
export function mapHippelCoSoCells(buf: Uint8Array, instrumentCount: number, subsong = 0): HippelCellSpans {
  const patternsOff = u32BE(buf, 12);
  const tracksOff = u32BE(buf, 16);
  const songsOff = u32BE(buf, 20);
  const headersOff = u32BE(buf, 24);
  const numSongs = Math.max(1, Math.floor((headersOff - songsOff) / 6));
  const songs = readCoSoSongs(buf, numSongs, songsOff, tracksOff);
  const song = songs[subsong] ?? songs[0];
  return decodeCoSoGrid(buf, patternsOff, song.pointer, Math.floor(song.length / 12), instrumentCount).spans;
}

/**
 * The CoSo layout's nominal rows per block (the encoder's row count). The display grid is not this long: its patterns
 * are as long as the position lasts in replayer steps (decodeCoSoGrid).
 */
const COSO_ROWS_PER_STEP = 16;

/** The CoSo note index that `cosoNoteToXM(index, 0)` shows as `xmNote`, or null. */
export function cosoIndexForXM(xmNote: number): number | null {
  for (let i = 0; i <= 83; i++) if (cosoNoteToXM(i, 0) === xmNote) return i;
  return null;
}

/**
 * Decode subsong steps into a time-aligned grid: one grid row is one replayer step (song.speed vblanks), one song
 * position is one grid pattern.
 *
 * Each voice is independent in the replayer (hippel.c step_voice): an event lasts (row speed + 1) steps, where the row
 * speed is the last FE n / FD n read and stays in force across patterns and positions. A note event is its note byte,
 * an info byte (low five bits: volume sequence = instrument - 1) and, when the info byte's top bits are set, one more
 * byte. The event sits on the row of the step it starts on; the steps it holds are empty rows with no bytes behind
 * them. FE n takes no time of its own (it is read on into the next event, so its bytes belong to that event's span);
 * FD n is an empty row that lasts n + 1 steps. The row speed is therefore not shown in the cells: it is the spacing
 * of the events. A position lasts as long as its longest voice (equal for every voice in practice); a shorter voice
 * is padded with empty rows.
 *
 * The step adds its track transpose to every note, so writing a cell back subtracts it again.
 */
export function decodeCoSoGrid(
  buf: Uint8Array,
  patternsOff: number,
  songPointer: number,
  stepCount: number,
  instrumentCount: number,
): { rows: TrackerCell[][][]; spans: HippelCellSpans } {
  const rows: TrackerCell[][][] = [];
  const spans: HippelCellSpans = [];
  // Each voice's sound transpose: the step's third byte, kept until a step sets
  // a new one. The replayer treats a byte above 127 as a position command
  // (volume fade, speed, stop) that leaves the transpose as it was.
  const soundTransp = [0, 0, 0, 0];
  // Each voice's row speed (FE n / FD n): it carries over into the next pattern and position. The replayer starts at 0.
  const rowSpeed = [0, 0, 0, 0];
  for (let stepIdx = 0; stepIdx < stepCount; stepIdx++) {
    const stepBase = songPointer + stepIdx * 12;
    const voices: { row: number; cell: TrackerCell; span: HippelCellSpan }[][] = [[], [], [], []];
    const lasts = [0, 0, 0, 0];
    for (let ch = 0; ch < 4; ch++) {
      const chBase = stepBase + ch * 3;
      if (chBase + 3 > buf.length) continue;
      const patIdx = u8(buf, chBase);
      const trackTransp = s8(buf, chBase + 1);
      if (buf[chBase + 2] <= 127) soundTransp[ch] = buf[chBase + 2];
      const sndT = soundTransp[ch];
      const patPtrOff = patternsOff + patIdx * 2;
      let pos = patPtrOff + 2 <= buf.length ? u16BE(buf, patPtrOff) : 0;
      let at0 = -1; // where the speed changes (FE n) read since the last event start: they belong to the event after them
      let time = 0;
      while (pos < buf.length) {
        const v = s8(buf, pos);
        const at = at0 >= 0 ? at0 : pos;
        const eventAt = pos;
        if (v === -1) break; // end of pattern
        if (v === -2) {
          at0 = at;
          rowSpeed[ch] = pos + 1 < buf.length ? buf[pos + 1] : 0;
          pos += 2;
        } else if (v === -3) {
          // FD n: set the row speed and wait; an empty row of n + 1 steps.
          rowSpeed[ch] = pos + 1 < buf.length ? buf[pos + 1] : 0;
          pos += 2;
          at0 = -1;
          const baseline = emptyCell();
          voices[ch].push({ row: time, cell: baseline, span: cosoSpan(at, pos - at, eventAt, baseline, trackTransp, false, sndT) });
          time += rowSpeed[ch] + 1;
        } else {
          // Every other byte is a note event (hippel.c step_voice). Bit 7 set: the pitch
          // changes without an instrument trigger, so the cell shows the note and no instrument.
          const noTrigger = v < 0;
          at0 = -1;
          pos++;
          let infoVal = 0;
          if (pos < buf.length) { infoVal = s8(buf, pos); pos++; }
          let param = -1;
          if ((infoVal & 0xE0) !== 0 && pos < buf.length) param = buf[pos++]; // infoPrev
          // The replayer plays envelope (info & 31) + sound transpose, byte
          // wrapped, and falls back to envelope 0 when that is past the table.
          const envIdx = ((infoVal & 31) + sndT) & 0xFF;
          const instrNum = noTrigger ? 0 : envIdx < instrumentCount ? envIdx + 1 : 1;
          const baseline: TrackerCell = {
            note: cosoNoteToXM(v & 0x7F, trackTransp),
            instrument: instrNum,
            volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
          };
          // The parameter byte is the portamento rate (info bit 5) and the replacement frequency sequence (bit 6).
          if (param >= 0 && (infoVal & 0x20) !== 0) addCellEffect(baseline, HC_FX.portamento, param);
          if (param >= 0 && (infoVal & 0x40) !== 0) addCellEffect(baseline, HC_FX.altSequence, param);
          voices[ch].push({ row: time, cell: baseline, span: cosoSpan(at, pos - at, eventAt, baseline, trackTransp, true, sndT) });
          time += rowSpeed[ch] + 1;
        }
      }
      lasts[ch] = time;
    }
    const length = Math.max(1, ...lasts);
    const stepRows: TrackerCell[][] = [];
    const stepSpans: (HippelCellSpan | null)[][] = [];
    for (let ch = 0; ch < 4; ch++) {
      const chRows: TrackerCell[] = Array.from({ length }, () => emptyCell());
      const chSpans: (HippelCellSpan | null)[] = new Array(length).fill(null);
      for (const e of voices[ch]) {
        chRows[e.row] = e.cell;
        chSpans[e.row] = e.span;
      }
      stepRows.push(chRows);
      stepSpans.push(chSpans);
    }
    rows.push(stepRows);
    spans.push(stepSpans);
  }
  return { rows, spans };
}

/**
 * A span holding a note event (`isNote`) or a -3 (FD) command, with the -2 (FE)
 * speed changes in front of it (`offset` .. `eventAt`). FE takes no time: it is
 * read with the event after it in the same step, so it is no row of its own. FD
 * is a row (speed change and wait), shown as an empty row. CoSo has no
 * rest byte either. So only a note event can be rewritten, only with another
 * note, and a note keeps the info byte's top bits (and so its length).
 */
function cosoSpan(
  offset: number, length: number, eventAt: number, baseline: TrackerCell, trackTransp: number, isNote: boolean, soundTransp: number,
): HippelCellSpan {
  return {
    offset, length, baseline, transpose: { note: trackTransp, instrument: soundTransp },
    encode(cell, file) {
      if (!isNote) {
        // FD n is the whole row (its speed is the spacing of the events, not a cell field): it stays an empty row.
        if ((cell.note ?? 0) !== 0 || (cell.instrument ?? 0) !== 0) return null;
        return file.slice(offset, offset + length);
      }
      if ((cell.note ?? 0) === 0) return null;
      const idx = cosoIndexForXM(cell.note);
      if (idx === null) return null;
      const noteVal = idx - trackTransp;
      if (noteVal < 0 || noteVal > 0x7F) return null;
      // A note without an instrument trigger (bit 7) stays one; its info byte is kept as it is.
      const noTrigger = file[eventAt] & 0x80;
      const noteByte = noTrigger | noteVal;
      if (noteByte >= 0xFD) return null;
      const oldInfo = file[eventAt + 1];
      const inst = cell.instrument ?? 0;
      // The cell shows envelope + sound transpose, so write it back less it.
      const low = inst > 0 && !noTrigger ? (inst - 1 - soundTransp) & 0xFF : oldInfo & 31;
      if (low > 31) return null;
      const info = (oldInfo & 0xE0) | low;
      // The speed changes (FE n) in front of the event stay as they are: the row speed is not a cell field.
      const prefix = [...file.subarray(offset, eventAt)];
      const out = [...prefix, noteByte, info];
      if ((info & 0xE0) !== 0) out.push(hippelParamOf(cell) ?? file[eventAt + 2]);
      return out.length === length ? new Uint8Array(out) : null;
    },
  };
}

// ── Helper functions ─────────────────────────────────────────────────────────

/** The note parameter byte the cell's Portamento / Frequency Sequence effect holds, or null when it shows neither. */
function hippelParamOf(cell: TrackerCell): number | null {
  const c = cell as unknown as Record<string, number | undefined>;
  for (const [t, v] of [['effTyp', 'eff'], ['effTyp2', 'eff2']] as const) {
    if (c[t] === HC_FX.portamento || c[t] === HC_FX.altSequence) return (c[v] ?? 0) & 0xFF;
  }
  return null;
}

function emptyCell(): TrackerCell {
  return { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
}

function createEmptyPattern(filename: string, instrumentCount: number): Pattern {
  return {
    id: 'pattern-0',
    name: 'Pattern 0',
    length: 16,
    channels: Array.from({ length: 4 }, (_, ch) => ({
      id: `channel-${ch}`,
      name: `Channel ${ch + 1}`,
      muted: false,
      solo: false,
      collapsed: false,
      volume: 100,
      pan: (ch === 0 || ch === 3) ? -50 : 50,
      instrumentId: null,
      color: null,
      rows: Array.from({ length: 16 }, () => emptyCell()),
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const,
      sourceFile: filename,
      importedAt: new Date().toISOString(),
      originalChannelCount: 4,
      originalPatternCount: 0,
      originalInstrumentCount: instrumentCount,
    },
  };
}
