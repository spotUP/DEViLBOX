/**
 * RonKlarenParser.ts — Ron Klaren Sound Module native parser
 *
 * Ron Klaren is a 4-channel Amiga tracker whose modules are Amiga Hunk executables.
 * Files are identified by:
 *   - uint32 BE 0x000003F3 at offset 0 (Amiga HUNK_HEADER magic)
 *   - "RON_KLAREN_SOUNDMODULE!" (23 bytes) at offset 40
 *
 * Extensions: .rk (also .rkb)
 *
 * Reference: NostalgicPlayer RonKlarenWorker.cs (authoritative loader/replayer)
 * Reference music: /Users/spot/Code/DEViLBOX/Reference Music/Ron Klaren/
 *
 * Binary layout (Amiga HUNK executable):
 *   The module contains embedded player code in M68k machine language.
 *   All data offsets are found by scanning the M68k code for known instruction sequences.
 *
 *   The parser scans the first 0xA40 bytes (MinFileSize=0xA40) of the player
 *   code section (starting at AMIGA_HUNK_SIZE=32) to find:
 *   - Number of sub-songs (by counting MOVE.W #n,D0 sequences before main JSR table)
 *   - CIA timer value (for tempo calculation)
 *   - Sub-song info offset (4 × uint32 BE track list pointers per sub-song)
 *   - Instrument offset, arpeggio offset (from code)
 *
 * Track format: variable-length stream of commands
 *   0x00-0x7F: note byte (0-based index into period table) followed by waitCount byte
 *     - waitCount == 0: set the period and read on in the same tick; no sample starts, so it takes no row
 *     - waitCount > 0: trigger note; it lasts ((waitCount*4-1) & 0xff) + 1 ticks (an 8-bit counter)
 *   0x80 (SetArpeggio): + 1 byte arpeggio number
 *   0x81 (SetPortamento): + endNote(1) + increment(1) + waitCount(1). Slides the sounding note; starts none.
 *   0x82 (SetInstrument): + 1 byte instrument number
 *   0x83 (EndSong): the whole song restarts, all four channels
 *   0x84 (ChangeAdsrSpeed): + 1 byte speed
 *   0x85 (EndSong2): as 0x83
 *   0xFF (EndOfTrack): end of this track, advance to next track in position list
 *   The replayer tests for 80, 81, 82, 83, 84, 85 in that order, once each per pass; a byte >= 0x80 that is
 *   left after that (unknown, or a command out of order) ends the track (parse_track_data in
 *   third-party/nuade/players/ronklaren/ronklaren.c).
 *   Instrument, arpeggio and ADSR speed stay set from one track to the next.
 *
 * Track list (per voice per sub-song):
 *   Sequence of: uint32 BE trackOffset(from hunk start) + uint16 skip + int16 transpose + uint16 skip + uint16 repeatTimes
 *   Terminated when trackOffset's MSB is set (< 0 as int32)
 *
 * Instrument format (32 bytes each):
 *   int32 BE sampleOffset (from hunk start)
 *   int32 BE vibratoOffset (from hunk start)
 *   uint8 type (0=Synthesis, 1=Sample)
 *   uint8 phaseSpeed
 *   uint8 phaseLengthInWords
 *   uint8 vibratoSpeed
 *   uint8 vibratoDepth
 *   uint8 vibratoDelay
 *   4 × (point(1) + increment(1)) = 8 bytes ADSR
 *   int8 phaseValue
 *   int8 phaseDirection (<0 = true)
 *   uint8 phasePosition
 *   7 bytes padding
 *   Total: 4+4+6+8+3+7 = 32 bytes
 *
 * Sample record (at instrument.sampleOffset):
 *   int32 BE sampleDataOffset (from hunk start)
 *   uint16 BE lengthInWords
 *   uint16 BE phaseIndex
 *
 * Vibrato record (at instrument.vibratoOffset):
 *   uint32 BE tableOffset (from hunk start)
 *   uint16 BE length (in words → bytes = length*2)
 *
 * Period table (from Tables.cs): 70 entries, index 0-69.
 *   Index 36 = 856 = ProTracker C-1 = grid note 13.
 *
 * Grid note = the stored (typed) note; the track entry's transpose is the layout's playTranspose
 * (docs/FORMAT_TYPED_NOTE_GRID.md). Octave: the name of the stored index's period plus the instrument's audible
 * shift. Synthesis instruments loop a wave of 8 to 32 bytes: 8 bytes at period 1712 sound at 259 Hz (middle C),
 * where the plain period name is C-0.
 * Exception: a recorded sample's cell shows the note heard, stored index plus the position's transpose, so its
 * playTranspose is 0 (owner decision 2026-12-19). `entryTranspose` is the transpose the replayer adds, for every cell.
 */

import { isPitchedNote } from '@/lib/tracker/noteValue';
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { Pattern, TrackerCell, InstrumentConfig } from '@/types';
import type { RonKlarenConfig } from '@/types/instrument/exotic';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { RK_FX } from './commandStreamEffectGlyphs';
import { addCellEffect, cellEffects, effectColumnsMeta, effectEditPatches } from './cellEffectSlots';
import { encodeRonKlarenCell, ronKlarenGridNote, ronKlarenNoteIndex } from '@/engine/uade/encoders/RonKlarenEncoder';
import { createSamplerInstrument } from './AmigaUtils';
import { audibleShift } from '@/lib/amiga/audibleShift';

// ── Constants ──────────────────────────────────────────────────────────────

const AMIGA_HUNK_MAGIC = 0x3f3;
const AMIGA_HUNK_SIZE = 32;
const HEADER_SIZE = 32;
const MIN_FILE_SIZE = 0xa40;
const SIGNATURE = 'RON_KLAREN_SOUNDMODULE!';
const SIGNATURE_OFFSET = 40;
const PAL_CLOCK = 3546895;

/**
 * Ron Klaren period table (verbatim from Tables.cs).
 * 70 entries indexed 0-69.
 * Index 36 = period 856 = ProTracker C-1 = grid note 13.
 */
const RK_PERIODS: number[] = [
  6848, 6464, 6096, 5760, 5424, 5120, 4832, 4560, 4304, 4064, 3840, 3616,
  3424, 3232, 3048, 2880, 2712, 2560, 2416, 2280, 2152, 2032, 1920, 1808,
  1712, 1616, 1524, 1440, 1356, 1280, 1208, 1140, 1076, 1016,  960,  904,
   856,  808,  762,  720,  678,  640,  604,  570,  538,  508,  480,  452,
   428,  404,  381,  360,  339,  320,  302,  285,  269,  254,  240,  226,
   214,  202,  190,  180,  170,  160,  151,  143,  135,  127,
];

/** Longest grid the parser builds; a song that repeats later than this gets the notice. */
const MAX_ROWS = 65536;

// ── Utilities ──────────────────────────────────────────────────────────────

function u16BE(b: Uint8Array, off: number): number {
  return (b[off] << 8) | b[off + 1];
}

function u32BE(b: Uint8Array, off: number): number {
  return ((b[off] << 24) | (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3]) >>> 0;
}

function s32BE(b: Uint8Array, off: number): number {
  const v = u32BE(b, off);
  return v >= 0x80000000 ? v - 0x100000000 : v;
}

function s16BE(b: Uint8Array, off: number): number {
  const v = u16BE(b, off);
  return v >= 0x8000 ? v - 0x10000 : v;
}

function s8(v: number): number {
  return v < 128 ? v : v - 256;
}

function periodToRate(period: number): number {
  if (period <= 0) return 8287;
  return Math.round(PAL_CLOCK / (2 * period));
}

// ── Format Identification ──────────────────────────────────────────────────

export function isRonKlarenFormat(bytes: Uint8Array): boolean {
  if (bytes.length < MIN_FILE_SIZE) return false;

  // Check Amiga HUNK header magic at offset 0
  const magic = u32BE(bytes, 0);
  if (magic !== AMIGA_HUNK_MAGIC) return false;

  // Check signature at offset 40
  let sig = '';
  for (let i = 0; i < SIGNATURE.length; i++) {
    sig += String.fromCharCode(bytes[SIGNATURE_OFFSET + i]);
  }
  return sig === SIGNATURE;
}

// ── Internal types ─────────────────────────────────────────────────────────

interface RkTrack { trackNumber: number; transpose: number; repeatTimes: number; }
interface RkSongInfo { positions: RkTrack[][]; /* [4][N] */ }
interface RkSample { sampleDataOffset: number; lengthInWords: number; phaseIndex: number; }
interface RkInstrument {
  sampleOffset: number;
  vibratoOffset: number;
  isSample: boolean; // true=Sample, false=Synthesis
  phaseSpeed: number;
  phaseLengthInWords: number;
  vibratoSpeed: number;
  vibratoDepth: number;
  vibratoDelay: number;
  adsr: Array<{ point: number; increment: number }>;
  phaseValue: number;
  phaseDirection: boolean;
  phasePosition: number;
  // Resolved indices (filled after loading)
  sampleNumber: number;
  vibratoNumber: number;
}

// ── Format scanner (M68k code analysis) ───────────────────────────────────

interface ScanResult {
  numberOfSubSongs: number;
  ciaValue: number;
  subSongInfoOffset: number;
  instrumentOffset: number;
  arpeggioOffset: number;
  clearAdsrStateOnPortamento: boolean;
}

function scanModuleCode(bytes: Uint8Array): ScanResult | null {
  const fileLen = bytes.length;
  // The search buffer is the first MIN_FILE_SIZE bytes of the code section (starting at AMIGA_HUNK_SIZE)
  const searchLen = Math.min(MIN_FILE_SIZE, fileLen - AMIGA_HUNK_SIZE);
  if (searchLen < 64) return null;

  const buf = bytes.subarray(AMIGA_HUNK_SIZE, AMIGA_HUNK_SIZE + searchLen);
  const bufLen = buf.length;

  // ── Find number of sub-songs ───────────────────────────────────────────
  // Skip leading JMP ($4e $f9) instructions (6 bytes each), then count MOVE.W #n,D0 (0x30 0x3c ... 8 bytes each)
  // HeaderSize=32 is an offset within the search buffer (the player code header within the hunk),
  // NOT a file offset. NostalgicPlayer scans from searchBuffer[HeaderSize].
  let index = HEADER_SIZE;

  // Skip JMPs
  while (index + 6 <= bufLen && buf[index] === 0x4e && buf[index + 1] === 0xf9) {
    index += 6;
  }
  if (index >= bufLen - 6) return null;

  let numberOfSubSongs = 0;
  while (index + 8 <= bufLen && buf[index] === 0x30 && buf[index + 1] === 0x3c) {
    numberOfSubSongs++;
    index += 8;
  }
  if (numberOfSubSongs === 0) return null;

  // ── Find song speed (CIA value) and IRQ routine offset ─────────────────
  // Re-scan from header start to find init function (either 0x61 0x00 BSR or 0x33 0xfc MOVE.W)
  index = HEADER_SIZE;
  let ciaLoValue = 0, ciaHiValue = 0;
  let irqOffset = 0;
  let initOffset = 0;
  let foundInit = false;

  for (let i = 0; i < 2 && !foundInit; i++) {
    if (index + 6 > bufLen || buf[index] !== 0x4e || buf[index + 1] !== 0xf9) break;
    const dest = (buf[index + 2] << 24) | (buf[index + 3] << 16) | (buf[index + 4] << 8) | buf[index + 5];
    if (dest < 0 || dest >= bufLen) { index += 6; continue; }
    if ((buf[dest] === 0x61 && buf[dest + 1] === 0x00) || (buf[dest] === 0x33 && buf[dest + 1] === 0xfc)) {
      initOffset = dest;
      foundInit = true;
    }
    index += 6;
  }

  if (!foundInit) {
    // Try VBlank player fallback: third JMP (HeaderSize + 6 per NostalgicPlayer)
    index = HEADER_SIZE + 6; // second JMP
    if (index + 6 <= bufLen && buf[index] === 0x4e && buf[index + 1] === 0xf9) {
      const playOffset = (buf[index + 2] << 24) | (buf[index + 3] << 16) | (buf[index + 4] << 8) | buf[index + 5];
      if (playOffset >= 0 && playOffset < bufLen && buf[playOffset] === 0x41 && buf[playOffset + 1] === 0xfa) {
        irqOffset = playOffset;
        // VBlank: CIA = 14187 (PAL 50Hz)
        ciaLoValue = 14187 & 0xff;
        ciaHiValue = (14187 >> 8) & 0xff;
      }
    }
  } else {
    // Scan init function for CIA register writes and IRQ vector
    let idx2 = initOffset;
    while (idx2 + 10 <= bufLen && !(buf[idx2] === 0x4e && buf[idx2 + 1] === 0x75)) {
      if (buf[idx2] === 0x13 && buf[idx2 + 1] === 0xfc) {
        const value = buf[idx2 + 3];
        const adr = (buf[idx2 + 4] << 24) | (buf[idx2 + 5] << 16) | (buf[idx2 + 6] << 8) | buf[idx2 + 7];
        idx2 += 6;
        if ((adr >>> 0) === 0xbfd400) ciaLoValue = value;
        else if ((adr >>> 0) === 0xbfd500) ciaHiValue = value;
      } else if (buf[idx2] === 0x23 && buf[idx2 + 1] === 0xfc) {
        const srcAdr = (buf[idx2 + 2] << 24) | (buf[idx2 + 3] << 16) | (buf[idx2 + 4] << 8) | buf[idx2 + 5];
        const destAdr = (buf[idx2 + 6] << 24) | (buf[idx2 + 7] << 16) | (buf[idx2 + 8] << 8) | buf[idx2 + 9];
        idx2 += 8;
        if ((destAdr >>> 0) === 0x00000078) irqOffset = srcAdr;
      }
      idx2 += 2;
    }
  }

  const ciaValue = ((ciaHiValue << 8) | ciaLoValue);

  // ── Find sub-song info offset ──────────────────────────────────────────
  // Start from irqOffset in search buffer, find "LEA xxx,A0" (0x41 0xfa)
  index = irqOffset >= 0 && irqOffset < bufLen ? irqOffset : 0;
  while (index + 2 <= bufLen && !(buf[index] === 0x41 && buf[index + 1] === 0xfa)) {
    index += 2;
  }
  if (index + 4 > bufLen) return null;

  const globalOffset = s16BE(buf, index + 2) + index + 2; // PC-relative displacement, signed
  // Make globalOffset absolute from start of file
  const globalOffsetAbs = globalOffset + AMIGA_HUNK_SIZE;
  index += 4;

  if (globalOffsetAbs >= fileLen) return null;

  // Find sub-song initializer pattern:
  // 0x02 0x40 0x00 0x0f 0x53 0x40 0xe9 0x48 0x47 0xf0
  let subSongInfoOffset = 0;
  while (index + 12 <= bufLen) {
    if (buf[index] === 0x4e && (buf[index + 1] === 0x73 || buf[index + 1] === 0x75)) break;
    if (
      buf[index] === 0x02 && buf[index + 1] === 0x40 && buf[index + 2] === 0x00 && buf[index + 3] === 0x0f &&
      buf[index + 4] === 0x53 && buf[index + 5] === 0x40 &&
      buf[index + 6] === 0xe9 && buf[index + 7] === 0x48 &&
      buf[index + 8] === 0x47 && buf[index + 9] === 0xf0
    ) {
      subSongInfoOffset = globalOffset + s16BE(buf, index + 10) + AMIGA_HUNK_SIZE;
      break;
    }
    index += 2;
  }

  // The replayer refuses a module without this code; a guessed offset would give invented notes.
  if (subSongInfoOffset <= 0 || subSongInfoOffset >= fileLen) return null;

  // ── Find instrument and arpeggio offsets ───────────────────────────────
  let instrumentOffset = 0, arpeggioOffset = 0;

  for (let i = HEADER_SIZE; i + 4 <= bufLen; i += 2) {
    if (buf[i] === 0x0c && buf[i + 1] === 0x12 && buf[i + 2] === 0x00) {
      if (buf[i + 3] === 0x82) {
        // Look for LEA (0x49 0xfa) nearby
        for (let j = i; j + 4 <= bufLen; j += 2) {
          if (buf[j] === 0x49 && buf[j + 1] === 0xfa) {
            instrumentOffset = s16BE(buf, j + 2) + j + 2 + AMIGA_HUNK_SIZE;
            break;
          }
        }
      }
      if (buf[i + 3] === 0x80) {
        for (let j = i; j + 4 <= bufLen; j += 2) {
          if (buf[j] === 0x49 && buf[j + 1] === 0xfa) {
            arpeggioOffset = s16BE(buf, j + 2) + j + 2 + AMIGA_HUNK_SIZE;
            break;
          }
        }
      }
    }
    if (instrumentOffset !== 0 && arpeggioOffset !== 0) break;
  }

  if (instrumentOffset === 0 || arpeggioOffset === 0) return null;
  if (instrumentOffset >= fileLen || arpeggioOffset >= fileLen) return null;

  // ── Check clearAdsrStateOnPortamento ────────────────────────────────────
  let clearAdsrStateOnPortamento = false;
  for (let i = HEADER_SIZE; i + 10 <= bufLen; i += 2) {
    if (buf[i] === 0x0c && buf[i + 1] === 0x12 && buf[i + 2] === 0x00 && buf[i + 3] === 0x81) {
      if (i + 10 <= bufLen && buf[i + 8] === 0x42 && buf[i + 9] === 0x68) {
        clearAdsrStateOnPortamento = true;
        break;
      }
    }
  }

  return {
    numberOfSubSongs,
    ciaValue,
    subSongInfoOffset,
    instrumentOffset,
    arpeggioOffset,
    clearAdsrStateOnPortamento,
  };
}

// ── Main parser ────────────────────────────────────────────────────────────

export function parseRonKlarenFile(bytes: Uint8Array, filename: string): TrackerSong | null {
  if (!isRonKlarenFormat(bytes)) return null;

  try {
    return parseInternal(bytes, filename);
  } catch (e) {
    console.warn('[RonKlarenParser] Parse failed:', e);
    return null;
  }
}

function parseInternal(bytes: Uint8Array, filename: string): TrackerSong | null {
  const fileLen = bytes.length;

  const scan = scanModuleCode(bytes);
  if (!scan) return null;

  const {
    numberOfSubSongs,
    ciaValue,
    subSongInfoOffset,
    instrumentOffset,
    arpeggioOffset,
    clearAdsrStateOnPortamento,
  } = scan;

  // ── Load sub-song track list offsets ────────────────────────────────────
  // Each sub-song entry: 4 × uint32 BE (track list pointers from file start)
  const subSongTrackOffsets: number[][] = [];

  for (let i = 0; i < numberOfSubSongs; i++) {
    const base = subSongInfoOffset + i * 16;
    if (base + 16 > fileLen) {
      break;
    }
    const offsets: number[] = [];
    for (let j = 0; j < 4; j++) {
      const trackListOffset = u32BE(bytes, base + j * 4) + AMIGA_HUNK_SIZE;
      if (trackListOffset >= fileLen) {
        break;
      }
      offsets.push(trackListOffset);
    }
    if (offsets.length < 4) break;
    subSongTrackOffsets.push(offsets);
  }

  if (subSongTrackOffsets.length === 0) return null;

  // ── Load track lists for each sub-song ──────────────────────────────────
  const subSongs: RkSongInfo[] = [];

  // Re-implement track list loading correctly (was muddled above)
  function loadTrackListClean(offset: number): RkTrack[] | null {
    const tracks: RkTrack[] = [];
    let off = offset;
    for (;;) {
      if (off + 4 > fileLen) return null;
      const rawTrackOffset = s32BE(bytes, off); // int32 BE
      if (rawTrackOffset < 0) break; // terminated

      // Per NostalgicPlayer source:
      //   trackOffset = moduleStream.Read_B_INT32()  → 4 bytes
      //   moduleStream.Seek(2, SeekOrigin.Current)   → skip 2
      //   transpose = moduleStream.Read_B_INT16()    → 2 bytes
      //   moduleStream.Seek(2, SeekOrigin.Current)   → skip 2
      //   repeatTimes = moduleStream.Read_B_UINT16() → 2 bytes
      // Total: 12 bytes per entry
      if (off + 12 > fileLen) return null;
      const transpose = s16BE(bytes, off + 6);
      const repeatTimes = u16BE(bytes, off + 10);
      const trackAbsOffset = rawTrackOffset + AMIGA_HUNK_SIZE;

      if (trackAbsOffset >= fileLen) return null; // the replayer refuses the module
      tracks.push({ trackNumber: trackAbsOffset, transpose, repeatTimes });
      off += 12;
    }
    return tracks.length > 0 ? tracks : null;
  }

  for (let i = 0; i < subSongTrackOffsets.length; i++) {
    const positions: RkTrack[][] = [];
    for (let ch = 0; ch < 4; ch++) {
      const trackList = loadTrackListClean(subSongTrackOffsets[i][ch]);
      if (!trackList) return null;
      positions.push(trackList);
    }
    subSongs.push({ positions });
  }

  if (subSongs.length === 0) return null;

  // ── Collect and load all unique tracks ────────────────────────────────
  // A "track" in RK is an absolute file offset. We load each unique track once.
  const trackOffsetToIndex = new Map<number, number>();
  const trackDataArrays: Uint8Array[] = [];
  const trackFileStarts: number[] = []; // file offset where each track's data begins

  function getOrLoadTrack(absOffset: number): number {
    if (trackOffsetToIndex.has(absOffset)) return trackOffsetToIndex.get(absOffset)!;
    const idx = trackDataArrays.length;
    trackOffsetToIndex.set(absOffset, idx);
    trackFileStarts.push(absOffset);
    // Load single track: read bytes until 0xFF (EndOfTrack), each cmd has variable length
    const data: number[] = [];
    let off = absOffset;
    while (off < fileLen) {
      const cmd = bytes[off];
      data.push(cmd);
      off++;
      if (cmd === 0xff) break; // EndOfTrack
      if (cmd < 0x80) {
        // Note: 1 byte following (waitCount)
        if (off < fileLen) data.push(bytes[off++]);
      } else if (cmd === 0x80) {
        // SetArpeggio: 1 arg
        if (off < fileLen) data.push(bytes[off++]);
      } else if (cmd === 0x81) {
        // SetPortamento: 3 args
        for (let i = 0; i < 3 && off < fileLen; i++) data.push(bytes[off++]);
      } else if (cmd === 0x82) {
        // SetInstrument: 1 arg
        if (off < fileLen) data.push(bytes[off++]);
      } else if (cmd === 0x83 || cmd === 0x85) {
        // EndSong / EndSong2: 0 args
      } else if (cmd === 0x84) {
        // ChangeAdsrSpeed: 1 arg
        if (off < fileLen) data.push(bytes[off++]);
      }
    }
    trackDataArrays.push(new Uint8Array(data));
    return idx;
  }

  // Process all sub-songs to load tracks and remap offsets to indices
  for (const songInfo of subSongs) {
    for (const posList of songInfo.positions) {
      for (const track of posList) {
        const idx = getOrLoadTrack(track.trackNumber);
        track.trackNumber = idx;
      }
    }
  }

  // ── Find max instrument / arpeggio counts from track data ─────────────
  let maxInstrument = 0, maxArpeggio = 0;
  for (const td of trackDataArrays) {
    for (let i = 0; i < td.length; i++) {
      const cmd = td[i];
      if (cmd === 0x82 && i + 1 < td.length) {
        maxInstrument = Math.max(maxInstrument, td[i + 1] + 1);
        i++;
      } else if (cmd === 0x80 && i + 1 < td.length) {
        maxArpeggio = Math.max(maxArpeggio, td[i + 1] + 1);
        i++;
      } else if (cmd < 0x80) {
        i++; // skip waitCount
      } else if (cmd === 0x81) {
        i += 3;
      } else if (cmd === 0x84) {
        i++;
      }
    }
  }

  // ── Load arpeggios ─────────────────────────────────────────────────────
  // Each arpeggio: 12 signed bytes
  const arpeggios: Int8Array[] = [];
  for (let i = 0; i < maxArpeggio; i++) {
    const base = arpeggioOffset + i * 12;
    if (base + 12 > fileLen) break;
    const arr = new Int8Array(12);
    for (let j = 0; j < 12; j++) arr[j] = s8(bytes[base + j]);
    arpeggios.push(arr);
  }

  // ── Load instruments ───────────────────────────────────────────────────
  // Instrument format: 32 bytes each (from NostalgicPlayer LoadInstruments)
  // int32 sampleOffset + int32 vibratoOffset + type(1) + phaseSpeed(1) + phaseLengthInWords(1) +
  // vibratoSpeed(1) + vibratoDepth(1) + vibratoDelay(1) + adsr[4]×(point+increment) = 8 +
  // phaseValue(1) + phaseDirection(1) + phasePosition(1) + seek(7) = 32 bytes total
  const instruments: RkInstrument[] = [];

  for (let i = 0; i < maxInstrument; i++) {
    const base = instrumentOffset + i * 32;
    if (base + 32 > fileLen) break;
    const rawSampleOffset = s32BE(bytes, base);
    const rawVibratoOffset = s32BE(bytes, base + 4);
    const typeVal = bytes[base + 8];
    const phaseSpeed = bytes[base + 9];
    const phaseLengthInWords = bytes[base + 10];
    const vibratoSpeed = bytes[base + 11];
    const vibratoDepth = bytes[base + 12];
    const vibratoDelay = bytes[base + 13];

    const adsr: Array<{ point: number; increment: number }> = [];
    for (let j = 0; j < 4; j++) {
      adsr.push({ point: bytes[base + 14 + j], increment: bytes[base + 18 + j] });
    }
    const phaseValue = s8(bytes[base + 22]);
    const phaseDirectionRaw = s8(bytes[base + 23]);
    const phaseDirection = phaseDirectionRaw < 0;
    const phasePosition = bytes[base + 24];

    const sampleAbsOffset = rawSampleOffset + AMIGA_HUNK_SIZE;
    const vibratoAbsOffset = rawVibratoOffset + AMIGA_HUNK_SIZE;

    instruments.push({
      sampleOffset: sampleAbsOffset,
      vibratoOffset: vibratoSpeed > 0 ? vibratoAbsOffset : -1,
      isSample: typeVal !== 0,
      phaseSpeed,
      phaseLengthInWords,
      vibratoSpeed,
      vibratoDepth,
      vibratoDelay,
      adsr,
      phaseValue,
      phaseDirection,
      phasePosition,
      sampleNumber: -1,
      vibratoNumber: -1,
    });
  }

  // ── Load samples and sample data ───────────────────────────────────────
  // Each instrument points to a sample record at sampleOffset (8 bytes):
  //   int32 BE sampleDataOffset (relative, + HUNK_SIZE to get absolute)
  //   uint16 BE lengthInWords
  //   uint16 BE phaseIndex
  const sampleOffsetToIndex = new Map<number, number>();
  const loadedSamples: RkSample[] = [];
  const sampleDataMap = new Map<number, Int8Array>();

  for (const instr of instruments) {
    const soff = instr.sampleOffset;
    if (soff < 0 || soff + 8 > fileLen) continue;

    if (!sampleOffsetToIndex.has(soff)) {
      const sampleDataRaw = s32BE(bytes, soff);
      const lengthInWords = u16BE(bytes, soff + 4);
      const phaseIndex = u16BE(bytes, soff + 6);
      const sampleDataAbs = sampleDataRaw + AMIGA_HUNK_SIZE;

      const idx = loadedSamples.length;
      sampleOffsetToIndex.set(soff, idx);

      loadedSamples.push({ sampleDataOffset: sampleDataAbs, lengthInWords, phaseIndex });

      // Load PCM data
      if (!sampleDataMap.has(sampleDataAbs) && sampleDataAbs >= 0 && sampleDataAbs + lengthInWords * 2 <= fileLen) {
        const byteLen = lengthInWords * 2;
        const pcm = new Int8Array(byteLen);
        for (let j = 0; j < byteLen; j++) pcm[j] = s8(bytes[sampleDataAbs + j]);
        sampleDataMap.set(sampleDataAbs, pcm);
      }
    }

    instr.sampleNumber = sampleOffsetToIndex.get(soff) ?? -1;
  }

  // ── Helper: build RonKlarenConfig from parsed instrument ────────────
  function buildRonKlarenConfig(instr: RkInstrument, pcm: Int8Array | undefined): RonKlarenConfig {
    const cfg: RonKlarenConfig = {
      isSample: instr.isSample,
      phaseSpeed: instr.phaseSpeed,
      phaseLengthInWords: instr.phaseLengthInWords,
      vibratoSpeed: instr.vibratoSpeed,
      vibratoDepth: instr.vibratoDepth,
      vibratoDelay: instr.vibratoDelay,
      adsr: instr.adsr.map(e => ({ point: e.point, increment: e.increment })),
      phaseValue: instr.phaseValue,
      phaseDirection: instr.phaseDirection,
      phasePosition: instr.phasePosition,
    };
    if (pcm && pcm.length > 0) {
      cfg.waveformData = Array.from(pcm);
    }
    return cfg;
  }

  /** Semitones the grid names this instrument's notes above their period: 0 for a recorded sample (audibleShift.ts). */
  const shiftOf = (instr: RkInstrument): number =>
    instr.isSample ? 0 : audibleShift((loadedSamples[instr.sampleNumber]?.lengthInWords ?? 0) * 2);

  // ── Build InstrumentConfig[] ───────────────────────────────────────────
  const instrumentConfigs: InstrumentConfig[] = [];

  // Instrument 0 is always the "empty" instrument in RK (skip it)
  for (let i = 0; i < instruments.length; i++) {
    const instr = instruments[i];
    const id = i + 1;

    if (instr.sampleNumber < 0 || instr.sampleNumber >= loadedSamples.length) {
      const rkConfig = buildRonKlarenConfig(instr, undefined);
      instrumentConfigs.push({
        id,
        name: '',
        type: 'synth' as const,
        synthType: 'RonKlarenWasmSynth' as const,
        ronKlaren: rkConfig,
        effects: [],
        volume: 0,
        pan: 0,
      } as InstrumentConfig);
      continue;
    }

    const sample = loadedSamples[instr.sampleNumber];
    const pcm = sampleDataMap.get(sample.sampleDataOffset);

    if (pcm && sample.lengthInWords > 0) {
      const pcmBytes = new Uint8Array(pcm.buffer);
      const period = RK_PERIODS[36]; // 856, C-1
      const sampleRate = periodToRate(period);
      const loopStart = instr.isSample ? 0 : 0;
      const loopEnd = (!instr.isSample && pcmBytes.length > 0) ? pcmBytes.length : 0;

      const samplerInstr = createSamplerInstrument(id, '', pcmBytes, 64, sampleRate, loopStart, loopEnd);
      // The sampler plays grid note N at periodMultiplier / noteToPeriod(N) bytes per second; N is named with the shift.
      if (samplerInstr.metadata?.modPlayback) samplerInstr.metadata.modPlayback.periodMultiplier = PAL_CLOCK * 2 ** (-shiftOf(instr) / 12);
      // Attach RonKlaren config to all instruments (sample or synthesis)
      const rkConfig = buildRonKlarenConfig(instr, pcm);
      samplerInstr.ronKlaren = rkConfig;
      samplerInstr.synthType = 'RonKlarenWasmSynth' as const;
      instrumentConfigs.push(samplerInstr);
    } else {
      const rkConfig = buildRonKlarenConfig(instr, undefined);
      instrumentConfigs.push({
        id,
        name: '',
        type: 'synth' as const,
        synthType: 'RonKlarenWasmSynth' as const,
        ronKlaren: rkConfig,
        effects: [],
        volume: 0,
        pan: 0,
      } as InstrumentConfig);
    }
  }

  // Ensure instrument 0 exists (empty instrument)
  if (instrumentConfigs.length === 0 || instrumentConfigs[0].id !== 1) {
    instrumentConfigs.unshift({
      id: 0,
      name: '',
      type: 'synth' as const,
      synthType: 'RonKlarenWasmSynth' as const,
      effects: [],
      volume: 0,
      pan: 0,
    } as InstrumentConfig);
  }

  // ── Walk the channels ──────────────────────────────────────────────────
  // Sub-song 0. The replayer walks each channel's position list on its own, so the channels
  // share one time line (docs/FORMAT_COMMAND_STREAM_GRID.md §4), cut into 64-row patterns.
  // The line ends where the song repeats: at the first EndSong, which restarts all channels, else
  // where all lists start together again; a shorter channel loops its list until then.
  // One grid row is the gcd of all note durations, so grid time equals audio time and every note
  // starts on a row.

  const primarySong = subSongs[0];
  const ROWS_PER_TRACK = 64; // rows per grid slice
  const RK_WAIT_TICKS = 4; // one wait unit

  /** One argument byte of a command before a note: the grid effect id, the file offset of the byte and its value. */
  interface RkArg { typ: number; at: number; val: number }
  interface RkEvent {
    tick: number;
    ticks: number;
    /** Stored period index (typed, transpose not added); -1 for a portamento, which starts no note. */
    noteIdx: number;
    instrNum: number;
    /** File offset of the note byte; -1 for a portamento. */
    at: number;
    /** File offset of the SetInstrument argument byte the instrument comes from; -1 when none precedes. */
    instrAt: number;
    args: RkArg[];
    transpose: number;
    position: number;
    /** Index of the track the event was read from, and the file offset of its wait byte. */
    track: number;
    waitAt: number;
  }
  interface RkWalk { events: RkEvent[]; tick: number; ended: boolean; instr: number; instrAt: number; pending: RkArg[] }

  const waitTicks = (wait: number): number => ((wait * RK_WAIT_TICKS - 1) & 0xff) + 1;
  const MAX_TICKS = MAX_ROWS * RK_WAIT_TICKS;

  /** Play one track once, as parse_track_data reads it. */
  function walkTrack(w: RkWalk, entry: RkTrack, position: number): void {
    const data = trackDataArrays[entry.trackNumber];
    const start = trackFileStarts[entry.trackNumber];
    let pos = 0;
    const arg = (typ: number): void => { w.pending.push({ typ, at: start + pos, val: data[pos] }); pos++; };
    const emit = (noteIdx: number, at: number, ticks: number, waitAt: number): void => {
      w.events.push({
        tick: w.tick, ticks, noteIdx, at, instrNum: w.instr, instrAt: w.instrAt, args: w.pending,
        transpose: entry.transpose, position, track: entry.trackNumber, waitAt,
      });
      w.pending = [];
      w.tick += ticks;
    };
    while (pos < data.length) {
      if (data[pos] === 0x80) { pos++; arg(RK_FX.arpeggio); }
      if (data[pos] === 0x81) {
        pos++;
        const ticks = waitTicks(data[pos + 2]);
        arg(RK_FX.portamentoEnd);
        arg(RK_FX.portamentoIncrement);
        arg(RK_FX.portamentoWait);
        emit(-1, -1, ticks, start + pos - 1);
        continue;
      }
      if (data[pos] === 0x82) { pos++; w.instrAt = start + pos; w.instr = data[pos++]; }
      if (data[pos] === 0x83) { w.ended = true; return; }
      if (data[pos] === 0x84) { pos++; arg(RK_FX.adsrSpeed); }
      if (data[pos] === 0x85) { w.ended = true; return; }
      if (!(data[pos] < 0x80)) return;
      const wait = data[pos + 1];
      // Wait 0 takes no time and starts no note. (The New Song blank uses one to name its highest instrument,
      // which keeps every instrument loaded.)
      if (wait > 0) emit(data[pos], start + pos, waitTicks(wait), start + pos + 1);
      pos += 2;
    }
  }

  /** Play a channel's position list once. */
  function walkList(w: RkWalk, list: RkTrack[]): void {
    list.forEach((entry, position) => {
      // The replayer's 16-bit counter plays a repeat count of 0 65536 times.
      for (let rep = entry.repeatTimes || 65536; rep > 0 && !w.ended && w.tick < MAX_TICKS; rep--) {
        const before = w.tick;
        walkTrack(w, entry, position);
        if (w.tick === before) break; // a track without notes takes no time, however often it repeats
      }
    });
  }

  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const walks = primarySong.positions.map((list): RkWalk => {
    const w: RkWalk = { events: [], tick: 0, ended: false, instr: 0, instrAt: -1, pending: [] };
    walkList(w, list);
    return w;
  });
  const passTicks = walks.map((w) => w.tick);
  let songTicks = walks.some((w) => w.ended)
    ? Math.min(...walks.filter((w) => w.ended).map((w) => w.tick))
    : passTicks.filter((t) => t > 0).reduce((a, b) => (a / gcd(a, b)) * b, 1);
  if (passTicks.every((t) => t === 0)) songTicks = 0;

  let gridUnmatchedReason: string | undefined;
  if (songTicks >= MAX_TICKS) {
    gridUnmatchedReason = 'The channels of this Ron Klaren song repeat together only after more rows than the grid can hold, so no notes are shown.';
  } else {
    walks.forEach((w, ch) => {
      while (!w.ended && passTicks[ch] > 0 && w.tick < songTicks) walkList(w, primarySong.positions[ch]);
      w.events = w.events.filter((e) => e.tick < songTicks);
    });
  }
  // A note on an instrument whose ADSR points are all 0 (instrument 0 in every module) makes no sound, but it ends the note before it, so it
  // shows with its stored note and instrument. One the grid has no name for shows its instrument only and does not hide the song's grid.
  const silent = (e: RkEvent): boolean => instruments[e.instrNum]?.adsr.every((a) => a.point === 0) ?? false;
  // Played into a voice that is silent already, and with no command of its own, it ends nothing: a rest, shown empty (the New Song blank is
  // made of these). The event before the first one is the last, which the loop plays before it.
  const rest = (events: RkEvent[], i: number): boolean =>
    events[i].noteIdx >= 0 && events[i].args.length === 0 && silent(events[i]) && silent(events[i - 1] ?? events[events.length - 1]);
  // Semitones from the stored note to the name in the grid. A wave: its audible shift. A recorded sample: the position-list entry's
  // transpose, so the cell names the period the sample plays at (owner decision 2026-12-19, docs/FORMAT_TYPED_NOTE_GRID.md).
  const nameShift = (index: number, transpose: number): number => {
    const instr = instruments[index];
    return !instr ? 0 : instr.isSample ? transpose : shiftOf(instr);
  };
  if (!gridUnmatchedReason && walks.some((w) => w.events.some((e) => e.noteIdx >= 0 && !silent(e) && ronKlarenGridNote(e.noteIdx, nameShift(e.instrNum, e.transpose)) === 0))) {
    gridUnmatchedReason = 'This Ron Klaren song holds notes outside the range the grid can show, so no notes are shown.';
  }
  if (gridUnmatchedReason) songTicks = 0;

  let rowTicks = 0;
  for (const w of walks) for (const e of w.events) rowTicks = gcd(rowTicks, e.ticks);
  rowTicks = Math.max(RK_WAIT_TICKS, rowTicks);
  const songRows = songTicks / rowTicks;

  interface RkLine { cell: TrackerCell; at: number; src: Array<{ typ: number; at: number }>; instrAt: number; instr: number; transpose: number; position: number }
  const lines = walks.map((w): RkLine[] => {
    const line: RkLine[] = [];
    if (songRows === 0) return line;
    for (const [i, e] of w.events.entries()) {
      const note = e.noteIdx >= 0 && !rest(w.events, i);
      const cell: TrackerCell = { note: note ? ronKlarenGridNote(e.noteIdx, nameShift(e.instrNum, e.transpose)) : 0, instrument: note ? e.instrNum + 1 : 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
      const src: Array<{ typ: number; at: number }> = [];
      for (const a of e.args) if (addCellEffect(cell, a.typ, a.val)) src.push({ typ: a.typ, at: a.at });
      line.push({ cell, src, transpose: e.transpose, position: e.position, at: e.at, instrAt: e.at >= 0 ? e.instrAt : -1, instr: e.instrNum });
      // Hold rows fill the note's ticks; they have no file position.
      for (let t = rowTicks; t < e.ticks; t += rowTicks) {
        line.push({ cell: { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }, src: [], transpose: e.transpose, position: e.position, at: -1, instrAt: -1, instr: e.instrNum });
      }
    }
    return line;
  });

  const trackerPatterns: Pattern[] = [];
  // Per pattern, channel and row: the file offset of the cell's command byte (-1: a hold row).
  const cellOffsetMap: number[][][] = [];
  // Per pattern, channel and row: the stream byte behind each effect of the cell (file offset, slot order) and the cell as parsed.
  const effectSourceMap: Array<Array<Array<Array<{ typ: number; at: number }>>>> = [];
  const parsedCells: TrackerCell[][][] = [];
  // Per pattern, channel and row: the position-list entry's transpose, which the replayer adds to the typed note.
  const transposeMap: number[][][] = [];
  // Per pattern, channel and row: the position-list entry the row plays from (-1: none). The replayer's setCell takes it.
  const positionMap: number[][][] = [];
  // Per pattern, channel and row: the file offset of the SetInstrument argument byte behind the cell's instrument (-1: none). One byte serves every
  // note until the next SetInstrument, so an instrument edit is written there and shows on each of those rows after a re-parse.
  const instrSourceMap: number[][][] = [];
  // Per pattern, channel and row: the instrument the replayer has selected (0-based), and the same by note byte offset for decodeCell.
  const playedInstrMap: number[][][] = [];
  const shiftByOffset = new Map<number, number>();

  for (let start = 0; start < songRows; start += ROWS_PER_TRACK) {
    const sliceRows = Math.min(ROWS_PER_TRACK, songRows - start);
    const at = (ch: number, r: number): RkLine | null => lines[ch][start + r] ?? null;
    const pick = <T,>(f: (l: RkLine) => T, none: T): T[][] =>
      Array.from({ length: 4 }, (_, ch) => Array.from({ length: sliceRows }, (_, r) => { const l = at(ch, r); return l ? f(l) : none; }));
    const channelRows = pick((l) => ({ ...l.cell }), { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 } as TrackerCell)
      .map((rows) => rows.map((c) => ({ ...c })));
    cellOffsetMap.push(pick((l) => l.at, -1));
    transposeMap.push(pick((l) => l.transpose, 0));
    positionMap.push(pick((l) => l.position, -1));
    instrSourceMap.push(pick((l) => l.instrAt, -1));
    playedInstrMap.push(pick((l) => l.instr, 0));
    effectSourceMap.push(pick((l) => l.src, []));
    parsedCells.push(channelRows.map((rows) => rows.map((c) => ({ ...c }))));
    const posIdx = trackerPatterns.length;

    trackerPatterns.push({
      id: `pattern-${posIdx}`,
      name: `Pattern ${posIdx}`,
      length: sliceRows,
      channels: channelRows.map((rows, ch) => ({
        id: `channel-${ch}`,
        name: `Channel ${ch + 1}`,
        muted: false,
        solo: false,
        collapsed: false,
        volume: 100,
        pan: ([-50, 50, 50, -50] as const)[ch] ?? 0,
        instrumentId: null,
        color: null,
        rows,
        ...effectColumnsMeta(rows),
      })),
      importMetadata: {
        sourceFormat: 'RK',
        sourceFile: filename,
        importedAt: new Date().toISOString(),
        originalChannelCount: 4,
        originalPatternCount: trackDataArrays.length,
        originalInstrumentCount: instruments.length,
      },
    });
  }

  if (trackerPatterns.length === 0) {
    trackerPatterns.push({
      id: 'pattern-0',
      name: 'Pattern 0',
      length: ROWS_PER_TRACK,
      channels: Array.from({ length: 4 }, (_, ch) => ({
        id: `channel-${ch}`,
        name: `Channel ${ch + 1}`,
        muted: false,
        solo: false,
        collapsed: false,
        volume: 100,
        pan: ([-50, 50, 50, -50] as const)[ch] ?? 0,
        instrumentId: null,
        color: null,
        rows: Array.from({ length: ROWS_PER_TRACK }, () => ({
          note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
        })),
      })),
      importMetadata: {
        sourceFormat: 'RK',
        sourceFile: filename,
        importedAt: new Date().toISOString(),
        originalChannelCount: 4,
        originalPatternCount: 0,
        originalInstrumentCount: 0,
      },
    });
  }

  const moduleName = filename.replace(/\.[^/.]+$/, '');

  // The replayer ticks at the CIA rate (PAL 709379 Hz / ciaValue); a tracker tick rate is BPM / 2.5.
  const bpm = ciaValue > 0 ? Math.round((709379 / ciaValue) * 2.5) : 125;

  for (const line of lines) for (const l of line) if (l.at >= 0 && !shiftByOffset.has(l.at)) shiftByOffset.set(l.at, nameShift(l.instr, l.transpose));
  const transposeAt = (pattern: number, row: number, channel: number): number => transposeMap[pattern]?.[channel]?.[row] ?? 0;
  /** The shift the cell's note is named with: an instrument edit counts when it can be written (on a row inside a wait, insertNote writes it). */
  const cellShift = (pattern: number, row: number, channel: number, cell: TrackerCell): number => {
    const inWait = (cellOffsetMap[pattern]?.[channel]?.[row] ?? -1) < 0;
    const writable = (inWait || (instrSourceMap[pattern]?.[channel]?.[row] ?? -1) >= 0) && cell.instrument >= 1 && cell.instrument <= instruments.length;
    return nameShift(writable ? cell.instrument - 1 : playedInstrMap[pattern]?.[channel]?.[row] ?? 0, transposeAt(pattern, row, channel));
  };
  /** Whether the stream can hold the note and the replayer has a period for it under this transpose. */
  const playable = (note: number, shift: number, transpose: number): boolean => {
    const index = ronKlarenNoteIndex(note, shift);
    return index >= 0 && index + transpose >= 0 && index + transpose < RK_PERIODS.length;
  };
  const noteRefused = (pattern: number, row: number, channel: number, cell: TrackerCell): boolean =>
    isPitchedNote(cell.note) && !playable(cell.note, cellShift(pattern, row, channel, cell), transposeAt(pattern, row, channel));

  /**
   * Put a note on a row inside a wait: the wait [n][w] becomes [n][a][note][w - a], so nothing after it moves. The track
   * grows, so it is written again at the end of the code hunk and every position-list entry that plays it points there.
   * An instrument other than the playing one is selected before the note and the old one again before the next note.
   */
  const insertNote = (buf: Uint8Array, pattern: number, row: number, channel: number, cell: TrackerCell): Uint8Array | null => {
    // Every insert grows the module, so a buffer of another length has its tracks elsewhere: read it again.
    if (buf.length !== fileLen) return parseRonKlarenFile(buf, filename)?.uadePatternLayout?.insertNote?.(buf, pattern, row, channel, cell) ?? null;
    if (row >= ROWS_PER_TRACK) return null;
    const tick = (pattern * ROWS_PER_TRACK + row) * rowTicks;
    const events = walks[channel]?.events ?? [];
    const e = events.find((ev) => tick >= ev.tick && tick < ev.tick + ev.ticks);
    if (!e) return null;
    const playing = e.instrAt >= 0 ? buf[e.instrAt] : e.instrNum;
    const instr = cell.instrument >= 1 && cell.instrument <= instruments.length ? cell.instrument - 1 : playing;
    const shift = nameShift(instr, e.transpose);
    if (!playable(cell.note ?? 0, shift, e.transpose)) return null;
    const index = ronKlarenNoteIndex(cell.note, shift);

    // A hold (clearNote: a portamento of increment 0) gives its command's place to the note.
    const hold = tick === e.tick && e.at < 0 && buf[e.waitAt - 1] === 0;
    if (tick === e.tick && !hold) {
      // Another place that plays this track put a note here already. The start of a real portamento takes no note.
      if (e.at < 0 || instr !== playing) return null;
      const out = buf.slice();
      out[e.at] = index;
      return out;
    }

    const start = trackFileStarts[e.track];
    const end = start + trackDataArrays[e.track].length;
    const before = (tick - e.tick) / RK_WAIT_TICKS;
    const head = hold ? [...buf.subarray(start, e.waitAt - 3)] : [...buf.subarray(start, e.waitAt), before];
    const tail = [...buf.subarray(e.waitAt + 1, end)];
    if (instr !== playing) {
      // The instrument to go back to must be the same wherever the track plays.
      const ownInstr = e.instrAt >= start && e.instrAt < end;
      if (!ownInstr && (subSongs.length > 1 || walks.some((w) => w.events.some((o) => o.waitAt === e.waitAt && o.instrNum !== e.instrNum)))) return null;
      head.push(0x82, instr);
      beforeNextNote(tail, 0x82, playing);
    }
    return replaceTrack(buf, start, [...head, index, e.ticks / RK_WAIT_TICKS - before, ...tail]);
  };

  /** Select an instrument (0x82) or an ADSR speed (0x84) for the next note of a track rest, unless it selects its own or the song ends there. */
  const beforeNextNote = (tail: number[], command: 0x82 | 0x84, value: number): void => {
    // The replayer reads arpeggio, portamento, instrument, end, ADSR speed in that order; one out of order ends the track.
    let next = 0;
    while (tail[next] === 0x80 || tail[next] === 0x81) next += tail[next] === 0x80 ? 2 : 4;
    if (command === 0x84 && tail[next] === 0x82) next += 2;
    if (tail[next] !== command && tail[next] !== 0x83 && tail[next] !== 0x85) tail.splice(next, 0, command, value);
  };

  /** Write a track again at the end of the code hunk and point every position-list entry that plays it there; null when the file has another shape. */
  const replaceTrack = (buf: Uint8Array, start: number, track: number[]): Uint8Array | null => {
    // The module is an Amiga executable with one code hunk; what follows the hunk (relocations) moves along.
    const longs = u32BE(buf, 28);
    const hunkEnd = AMIGA_HUNK_SIZE + longs * 4;
    if (u32BE(buf, 0) !== 0x3f3 || u32BE(buf, 8) !== 1 || (u32BE(buf, 20) & 0x3fffffff) !== longs || hunkEnd > buf.length) return null;
    const grow = Math.ceil(track.length / 4);
    const out = new Uint8Array(buf.length + grow * 4);
    out.set(buf.subarray(0, hunkEnd));
    out.set(track, hunkEnd);
    out.set(buf.subarray(hunkEnd), hunkEnd + grow * 4);
    const dv = new DataView(out.buffer);
    dv.setUint32(20, dv.getUint32(20) + grow);
    dv.setUint32(28, longs + grow);
    const lists = new Set(subSongTrackOffsets.flat());
    for (const list of lists) {
      for (let at = list; s32BE(buf, at) >= 0; at += 12) {
        if (s32BE(buf, at) + AMIGA_HUNK_SIZE === start) dv.setUint32(at, hunkEnd - AMIGA_HUNK_SIZE);
      }
    }
    return out;
  };

  /**
   * Take a note out, so the one before it sounds on. The player has no empty row: a note byte always starts a note. The wait goes to the
   * event before it in the track, the inverse of insertNote; where that cannot be (the first note of a track, a sum above 64 units, an
   * arpeggio that stays), a portamento of increment 0 holds the voice as long: it starts no sample and leaves the period (parse_track_portamento).
   */
  const clearNote = (buf: Uint8Array, pattern: number, row: number, channel: number, cell: TrackerCell): Uint8Array | string => {
    if (cell.note !== 0) return buf;
    if (buf.length !== fileLen) return parseRonKlarenFile(buf, filename)?.uadePatternLayout?.growCell?.(buf, pattern, row, channel, cell) ?? buf;
    const at = cellOffsetMap[pattern]?.[channel]?.[row] ?? -1;
    if (at < 0 || parsedCells[pattern][channel][row].note === 0) return buf;
    const events = walks[channel].events;
    const i = events.findIndex((e) => e.at === at && e.tick === (pattern * ROWS_PER_TRACK + row) * rowTicks);
    if (i < 0) return buf;
    const e = events[i];
    const start = trackFileStarts[e.track];
    const tail = [...buf.subarray(e.waitAt + 1, start + trackDataArrays[e.track].length)];
    const previous = events[i - 1];
    const sameTrack = previous && previous.track === e.track && previous.waitAt >= start && previous.waitAt < at;
    let commands = sameTrack ? previous.waitAt + 1 : start;
    let arpeggio = -1, instrument = -1, speed = -1, merge = !!sameTrack;
    for (let p = commands; p < at; p += 2) {
      if (buf[p] === 0x80) arpeggio = buf[p + 1];
      else if (buf[p] === 0x82) instrument = buf[p + 1];
      else if (buf[p] === 0x84) speed = buf[p + 1];
      else { commands = p + 2; merge = false; } // a note of wait 0 stays: it sets the period
    }
    const keepEffects = cellEffects(cell).length > 0;
    // The held note keeps its instrument and speed (a SetInstrument silences it): what the cleared note selected goes to the next one.
    if (instrument >= 0) beforeNextNote(tail, 0x82, instrument);
    if (speed >= 0 && keepEffects) beforeNextNote(tail, 0x84, speed);
    const units = e.ticks / RK_WAIT_TICKS;
    const joined = sameTrack ? previous.ticks / RK_WAIT_TICKS + units : 0;
    const keepArpeggio = arpeggio >= 0 && keepEffects;
    let track: number[];
    if (merge && !keepArpeggio && joined <= 64) {
      track = [...buf.subarray(start, previous.waitAt), joined, ...tail];
    } else if (clearAdsrStateOnPortamento) {
      return 'this module restarts the envelope on every hold, so the note cannot be taken out here';
    } else {
      track = [...buf.subarray(start, commands), ...(keepArpeggio ? [0x80, arpeggio] : []), 0x81, buf[at], 0, units, ...tail];
    }
    return replaceTrack(buf, start, track) ?? 'the module is not one code hunk';
  };

  const getOffset = (pattern: number, row: number, channel: number): number => cellOffsetMap[pattern]?.[channel]?.[row] ?? -1;

  // Build uadePatternLayout with getCellFileOffset for track indirection
  const uadePatternLayout: UADEPatternLayout = {
    formatId: 'ronKlaren',
    patternDataFileOffset: 0, // not used directly (getCellFileOffset overrides)
    bytesPerCell: 2, // note(1) + waitCount(1)
    rowsPerPattern: ROWS_PER_TRACK,
    numChannels: 4,
    numPatterns: trackerPatterns.length,
    moduleSize: bytes.byteLength,
    // A note the replayer cannot play leaves the stored command alone (effectPatches gives the reason).
    encodeCell: (cell, stored, channel = 0, pattern = 0, row = 0) => stored && cell.period === undefined && noteRefused(pattern, row, channel, cell) ? stored.slice() : encodeRonKlarenCell(cell, stored, cellShift(pattern, row, channel, cell)),
    encodeOverStored: true,
    decodeCell: (raw: Uint8Array, fileOffset?: number): TrackerCell => {
      // 2 bytes: noteIdx, waitCount
      const noteIdx = raw[0];
      const note = ronKlarenGridNote(noteIdx, shiftByOffset.get(fileOffset ?? -1) ?? 0);
      // Byte-exact carrier: the note is a lossy clamp and waitCount (raw[1]) is dropped
      // entirely from the XM view, so neither byte inverts. Stash both source bytes in the
      // invisible period carrier; encodeRonKlarenCell reproduces them verbatim. Private to
      // the round-trip path — the grid loop sets no period, so edited cells fall back.
      return {
        note, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
        period: (raw[0] << 8) | raw[1],
      };
    },
    effectPatches: (pattern, row, channel, cell) => {
      const was = parsedCells[pattern]?.[channel]?.[row];
      if (!was) return { patches: [], noteUnchanged: false };
      const sameNote = cell.note === was.note
        && (cell.note === 0 || cellShift(pattern, row, channel, cell) === cellShift(pattern, row, channel, was));
      if (!sameNote && noteRefused(pattern, row, channel, cell)) {
        return { patches: [], noteUnchanged: false, refusal: 'The Ron Klaren player has no such note for this instrument here' };
      }
      const cleared = cell.note === 0 && was.note !== 0;
      // Clearing the whole cell takes its commands out with the note (clearNote).
      const fx = cleared && cellEffects(cell).length === 0 ? { patches: [], refusal: null } : effectEditPatches(cell, was, effectSourceMap[pattern][channel][row] ?? []);
      const patches = fx.refusal ? [] : fx.patches;
      const instrAt = instrSourceMap[pattern]?.[channel]?.[row] ?? -1;
      if (instrAt >= 0 && cell.instrument !== was.instrument && cell.instrument >= 1 && cell.instrument <= 256) patches.push([instrAt, cell.instrument - 1]);
      // A rest typed over and cleared again: its own SetInstrument goes back to the silent instrument, so the running player stops the note.
      if (cell.note === 0 && was.note === 0 && cell.instrument === 0 && instrAt >= 0 && instrAt === getOffset(pattern, row, channel) - 1) patches.push([instrAt, playedInstrMap[pattern][channel][row]]);
      // An instrument with another shift names the same period differently: the note byte follows, so the grid note stays.
      return { patches, noteUnchanged: sameNote || cleared, refusal: fx.refusal };
    },
    insertNote,
    growCell: clearNote,
    // An inserted or cleared note moves its track to the end of the module: live edits need the offsets of the bytes that play.
    relayout: (module) => parseRonKlarenFile(module, filename)?.uadePatternLayout,
    // A recorded sample's cell holds the transpose already.
    playTranspose: (pattern, row, channel) => (instruments[playedInstrMap[pattern]?.[channel]?.[row] ?? -1]?.isSample ? 0 : transposeAt(pattern, row, channel)),
    entryTranspose: transposeAt,
    sourcePosition: (pattern, row, channel) => positionMap[pattern]?.[channel]?.[row] ?? -1,
    getCellFileOffset: (pattern: number, row: number, channel: number): number => {
      if (pattern < 0 || pattern >= cellOffsetMap.length) return -1;
      const patOffsets = cellOffsetMap[pattern];
      if (channel < 0 || channel >= patOffsets.length) return -1;
      const chOffsets = patOffsets[channel];
      if (row < 0 || row >= chOffsets.length) return -1;
      return chOffsets[row];
    },
  };

  return {
    name: moduleName,
    format: 'RK' as TrackerFormat,
    patterns: trackerPatterns,
    instruments: instrumentConfigs,
    songPositions: trackerPatterns.map((_, i) => i),
    songLength: trackerPatterns.length,
    restartPosition: 0,
    numChannels: 4,
    ...(gridUnmatchedReason ? { gridUnmatchedReason } : {}),
    initialSpeed: rowTicks,
    initialBPM: Math.max(32, Math.min(255, bpm)),
    linearPeriods: false,
    uadeEditableFileData: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    uadePatternLayout,
    // Native playback: the Ron Klaren WASM replayer (RonKlarenReplayer, ahead
    // of UADEEditable in WASM_ENGINES). Grid edits reach it through
    // writeCellToChipRam -> RonKlarenEngine.setCell (rk_set_cell).
    ronKlarenFileData: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  };
}
