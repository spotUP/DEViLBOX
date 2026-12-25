/**
 * SunTronicParser.ts — SunTronic (The Sun Machine) Amiga music format parser
 *
 * SunTronic modules are 68k executables (NOT Amiga HUNK files — raw code).
 * The player code IS the module. Data pointers are found by scanning for
 * specific 68k opcode patterns in the binary.
 *
 * Detection (from DTP_Check2 in suntronic_mod.asm):
 *   - Offset 0:  0x48E7FFFE  (MOVEM.L D0-A6,-(SP))
 *   - Offset 4:  0x4DFA      (LEA (d16,PC),A6)
 *   - Offset 8:  0x4A2E0018  OR  0x4A2E0010  (TST.B ($18,A6) or ($10,A6))
 *
 * Variant detection (from initsound):
 *   - Byte at module offset 11 determines the variant:
 *     - 0x18: 4 channels, per-voice stride 0x130 (304 bytes)
 *     - 0x10 with data[0x10] != 0: 4 channels, per-voice stride 0x68 (104 bytes)
 *     - 0x10 with data[0x10] == 0: 4 channels, per-voice stride 0x62 (98 bytes)
 *
 * Data pointer resolution (from initplayer):
 *   1. Scan for 0x43EE → next word is displacement → ptrA = modBase + disp + module[6..7] + 6
 *   2. Scan for two 0x45EE patterns → same resolution → ptrB and ptrC
 *   3. These pointers give: sample data table (ptrA), sequence data (ptrB), related data (ptrC)
 *
 * Reference: third-party/uade-3.05/amigasrc/players/suntronic/suntronic_mod.asm
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, TrackerCell } from '@/types';
import type { UADEVariablePatternLayout, VariableLengthEncoder } from '@/engine/uade/UADEPatternEncoder';
import { createSamplerInstrument } from './AmigaUtils';
import {
  isSunTronicV13Format,
  parseSunTronicV13Score,
  sunSynthToConfig,
} from './SunTronicV13';
import type { SunV13Score, SunCmdWidths } from './SunTronicV13';
import { sunPitchToNote } from './SunTronicV13';
import { decodeSunGroup, encodeSunGroup } from './sunGroupCodec';
import { decodeSunBlockPool, buildSunTronicNativeData, buildPoolRowIndex } from './sunNativeData';
import { walkSunTronic, sunWalkClockSkew, type SunSongWalk } from '@/engine/suntronic/SunTronicWalk';
import type { SunWalkGroup } from '@/engine/suntronic/SunTronicPlayer';
import { fileSubsongsField, type FileSubsongs } from '@/lib/import/fileSubsongs';
import { timeOrderPositions } from '@/lib/tracker/orderWalk';
import { sunWalkIn } from '@/engine/nuade/nuadeSunWalk';
import { nuadeImportModule } from '@/engine/nuade/nuadeProbe';
import { sunRawGrid } from './sunRawGrid';

// ── Binary helpers ──────────────────────────────────────────────────────────

function u16BE(buf: Uint8Array, off: number): number {
  return ((buf[off] << 8) | buf[off + 1]) >>> 0;
}

function u32BE(buf: Uint8Array, off: number): number {
  return (((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0);
}

function s16BE(buf: Uint8Array, off: number): number {
  const v = (buf[off] << 8) | buf[off + 1];
  return v < 0x8000 ? v : v - 0x10000;
}

// ── Encoder factory ─────────────────────────────────────────────────────────

/**
 * Build a VariableLengthEncoder for SunTronic V1.3 block pools.
 *
 * Two paths per cell:
 *
 *   Verbatim (sunRaw present): emit the exact bytes from `cell.sunRaw`.
 *   Covers unedited cells AND byte-splice edits (direct sunRaw mutation).
 *   The exporter uses this path for in-place note-byte mutations.
 *
 *   Re-encode (sunRaw undefined/null): an edit the group's own bytes cannot
 *   carry (patchSunGroup) clears sunRaw. `encodeSunGroup` is then called to
 *   synthesise fresh group bytes from the display cell fields.
 *
 * Cursor threading: the running `curInstr` is mirrored by re-decoding the
 * emitted bytes through `decodeSunGroup` after each group. This is the single
 * source of truth for the cursor-advance rule (note+select OR standalone
 * instrument-select), matching what `decodeSunGroup` computes when the player
 * reads the stream. Pool cells are always processed at transpose 0.
 */
export function makeSunTronicV13Encoder(
  widths: SunCmdWidths,
  numSampled: number,
): VariableLengthEncoder {
  return {
    formatId: 'sunTronic',
    encodePattern(rows: TrackerCell[]): Uint8Array {
      const out: number[] = [];
      let curInstr = 0;
      for (const cell of rows) {
        let bytes: number[];
        if (cell.sunRaw != null && cell.sunRaw.length > 0) {
          // Verbatim path: sunRaw is present — emit as-is (covers unedited cells
          // and byte-splice edits where the caller mutated sunRaw in place).
          bytes = cell.sunRaw;
        } else {
          // Re-encode path: sunRaw cleared by applySunNoteEdit — synthesise from
          // display fields via encodeSunGroup.
          bytes = encodeSunGroup(cell, 0, curInstr, numSampled, widths);
        }
        for (const b of bytes) out.push(b);
        // Re-decode the emitted bytes to advance curInstr exactly as decodeSunGroup
        // does when the player reads the stream (mirrors decodeSunGroup's rule for
        // note+select AND standalone instrument-select groups).
        const u8 = new Uint8Array(bytes);
        curInstr = decodeSunGroup(u8, 0, 0, curInstr, numSampled, widths, u8.length).curInstr;
      }
      return new Uint8Array(out);
    },
  };
}

// ── Format detection ────────────────────────────────────────────────────────

/**
 * Return true if the buffer is a SunTronic RAW-RIP module (headerless 68k
 * player code, .sun/.tsm).
 *
 * Mirrors DTP_Check2 from suntronic_mod.asm exactly:
 *   CMP.L #$48E7FFFE,(A0)    ; offset 0
 *   CMP.W #$4DFA,(4,A0)      ; offset 4
 *   CMP.L #$4A2E0018,(8,A0)  ; offset 8 variant A
 *   CMP.L #$4A2E0010,(8,A0)  ; offset 8 variant B
 */
export function isSunTronicRawRip(buffer: ArrayBuffer | Uint8Array): boolean {
  const buf = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (buf.length < 16) return false;

  if (u32BE(buf, 0) !== 0x48E7FFFE) return false;
  if (u16BE(buf, 4) !== 0x4DFA) return false;

  const off8 = u32BE(buf, 8);
  return off8 === 0x4A2E0018 || off8 === 0x4A2E0010;
}

/**
 * Return true for ANY SunTronic module: raw-rip (.sun/.tsm) OR V1.3
 * "Delirium" hunk executable (.src/.pc, SUNTronicTunes corpus).
 */
export function isSunTronicFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  return isSunTronicRawRip(buffer) || isSunTronicV13Format(buffer);
}

// ── Data pointer resolution ─────────────────────────────────────────────────

/**
 * Resolve data pointers by scanning for 68k opcodes, mirroring initplayer.
 *
 * From the ASM:
 *   1. Read word at offset 6 (the LEA displacement from offset 4) → base displacement
 *   2. Scan for 0x43EE → read next signed word → ptrDA = modBase + disp + baseDisp + 6
 *   3. Scan for first 0x45EE → same formula → ptrE2
 *   4. Scan for second 0x45EE → same formula → ptrD6
 *
 * Returns { ptrDA, ptrE2, ptrD6 } as file offsets, or null if scanning fails.
 */
function resolveDataPointers(buf: Uint8Array): {
  ptrDA: number; ptrE2: number; ptrD6: number;
} | null {
  const len = buf.length;
  if (len < 8) return null;

  // Base displacement from the LEA at offset 4: word at offset 6
  // ASM: MOVE.W (6,A0),D7 — this is the 16-bit displacement from the LEA (d16,PC),A6
  const baseDisp = s16BE(buf, 6);

  // Scan limit: half the file length in words (ASM: LSR.W #1,D7 on file size)
  // But the file size D0 from GetListData isn't the buf length — it's stored at modptr+4.
  // For scanning purposes, we just use the buffer length.
  const maxWords = Math.min(Math.floor(len / 2), 0x8000);

  // Step 1: Scan for 0x43EE from the beginning
  let pos = 0;
  let found43EE = -1;
  for (let i = 0; i < maxWords && pos + 3 < len; i++, pos += 2) {
    if (u16BE(buf, pos) === 0x43EE) {
      found43EE = pos;
      break;
    }
  }
  if (found43EE < 0 || found43EE + 3 >= len) return null;

  // ptrDA: modBase + displacement_after_43EE + baseDisp + 6
  // ASM: MOVE.L modptr,A2; ADD.W (A0),A2; ADD.W (6,A1),A2; ADDQ.W #6,A2
  // A0 points to the word AFTER 0x43EE (the displacement word)
  // A1 = modBase (start of file)
  const disp43EE = s16BE(buf, found43EE + 2);
  const ptrDA = disp43EE + baseDisp + 6;
  if (ptrDA < 0 || ptrDA >= len) return null;

  // Step 2: Continue scanning for first 0x45EE
  // ASM resets A0 to A1 (start of file) and D0 to D7 (full scan range)
  pos = 0;
  let wordsLeft = maxWords;
  let found45EE_1 = -1;
  for (; wordsLeft >= 0 && pos + 3 < len; wordsLeft--, pos += 2) {
    if (u16BE(buf, pos) === 0x45EE) {
      found45EE_1 = pos;
      pos += 2;
      wordsLeft--;
      break;
    }
  }
  if (found45EE_1 < 0) return null;

  // Step 3: Continue scanning for second 0x45EE from current position
  // ASM: CMP.W #$45EE,(A0)+ ... reuses same D0 counter
  let found45EE_2 = -1;
  for (; wordsLeft >= 0 && pos + 3 < len; wordsLeft--, pos += 2) {
    if (u16BE(buf, pos) === 0x45EE) {
      found45EE_2 = pos;
      pos += 2;
      break;
    }
  }
  if (found45EE_2 < 0 || found45EE_2 + 3 >= len) return null;

  // ptrE2: same formula as ptrDA but using the displacement after second 0x45EE
  // ASM at lbC000170: ADD.W (A0),A2; ADD.W (6,A1),A2; ADDQ.W #6,A2
  const disp45EE_2 = s16BE(buf, found45EE_2 + 2);
  const ptrE2 = disp45EE_2 + baseDisp + 6;
  if (ptrE2 < 0 || ptrE2 >= len) return null;

  // Step 4: Continue scanning for third 0x45EE
  // ASM at lbC000182: scans for next 0x45EE → ptrD6
  let found45EE_3 = -1;
  for (; wordsLeft >= 0 && pos + 3 < len; wordsLeft--, pos += 2) {
    if (u16BE(buf, pos) === 0x45EE) {
      found45EE_3 = pos;
      break;
    }
  }
  if (found45EE_3 < 0 || found45EE_3 + 3 >= len) return null;

  const disp45EE_3 = s16BE(buf, found45EE_3 + 2);
  const ptrD6 = disp45EE_3 + baseDisp + 6;
  if (ptrD6 < 0 || ptrD6 >= len) return null;

  return { ptrDA, ptrE2, ptrD6 };
}

// ── Sample extraction ───────────────────────────────────────────────────────

/**
 * Extract sample instruments from the data table.
 *
 * From initsound:
 *   - ptrDA points to the sample data table: 4 longwords (sample pointers)
 *     followed by 4 bytes (per-voice parameters stored at offset 0x12E in each voice).
 *   - Each sample pointer is an ABSOLUTE address from the original compilation.
 *     To convert to file offset: fileOff = absPtr - origin.
 *   - The origin (base address) = first longword at ptrE2. This is the absolute
 *     address that corresponds to file offset 0 (verified across all test files).
 *
 * Sample boundaries are determined by sorting the file offsets: each sample runs
 * from its offset to the start of the next sample (or the earliest data table).
 */
function extractSamples(buf: Uint8Array, ptrDA: number, ptrE2: number, ptrD6: number): InstrumentConfig[] {
  const instruments: InstrumentConfig[] = [];

  // Origin = first longword at ptrE2 = absolute address of file offset 0
  // This is used by initplayer's relocation loop (SUB.L D1,(A1); ADD.L D0,(A1))
  if (ptrE2 + 3 >= buf.length) return makePlaceholderInstruments(4);
  const origin = u32BE(buf, ptrE2);

  // Read 4 sample pointers from ptrDA (longwords)
  // ASM: MOVE.L (A1)+,(A0) — 4 iterations (D0=3, DBRA)
  const samplePtrs: number[] = [];
  for (let i = 0; i < 4; i++) {
    const off = ptrDA + i * 4;
    if (off + 3 >= buf.length) break;
    const absPtr = u32BE(buf, off);
    samplePtrs.push(absPtr);
  }

  if (samplePtrs.length < 4) {
    return makePlaceholderInstruments(4);
  }

  // Convert absolute pointers to file offsets
  const fileOffsets = samplePtrs.map(p => p - origin);

  // Build sorted list of unique valid file offsets for boundary detection
  const validOffsets = [...new Set(fileOffsets.filter(o => o >= 0 && o < buf.length))].sort((a, b) => a - b);
  // Upper boundary: earliest data table offset (samples precede the data area)
  const upperBound = Math.min(ptrDA, ptrE2, ptrD6, buf.length);
  validOffsets.push(upperBound);

  for (let i = 0; i < 4; i++) {
    const fileOff = fileOffsets[i];
    if (fileOff < 0 || fileOff >= buf.length) {
      instruments.push({
        id: i + 1, name: '', type: 'synth' as const,
        synthType: 'Synth' as const, effects: [], volume: 0, pan: 0,
      } as InstrumentConfig);
      continue;
    }

    // Find end of this sample: next boundary after fileOff
    const bIdx = validOffsets.indexOf(fileOff);
    const end = bIdx >= 0 && bIdx + 1 < validOffsets.length
      ? validOffsets[bIdx + 1]
      : Math.min(fileOff + 0x10000, buf.length);

    const pcmLength = end - fileOff;
    if (pcmLength > 0 && fileOff + pcmLength <= buf.length) {
      const pcm = buf.slice(fileOff, fileOff + pcmLength);
      instruments.push(createSamplerInstrument(
        i + 1, '', pcm, 64, 8287, 0, 0,
      ));
    } else {
      instruments.push({
        id: i + 1, name: '', type: 'synth' as const,
        synthType: 'Synth' as const, effects: [], volume: 0, pan: 0,
      } as InstrumentConfig);
    }
  }

  return instruments;
}

function makePlaceholderInstruments(count: number): InstrumentConfig[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1, name: '', type: 'synth' as const,
    synthType: 'Synth' as const, effects: [], volume: 0, pan: 0,
  } as InstrumentConfig));
}

// ── Main parser ─────────────────────────────────────────────────────────────

export function parseSunTronicFile(
  buffer: ArrayBuffer,
  filename: string,
  companionFiles?: Map<string, ArrayBuffer>,
  tunes?: FileSubsongs,
): TrackerSong {
  const buf = new Uint8Array(buffer);

  // V1.3 "Delirium" generation (hunk executable, .src/.pc) — real score decode.
  if (isSunTronicV13Format(buf)) {
    return parseSunTronicV13File(buffer, filename, companionFiles, tunes);
  }

  if (!isSunTronicRawRip(buf)) {
    throw new Error('Not a SunTronic module');
  }

  // ── Module name from filename ─────────────────────────────────────────────
  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName.replace(/\.sun$/i, '').replace(/\.tsm$/i, '') || baseName;

  // ── Variant detection ─────────────────────────────────────────────────────
  // Byte at offset 11 determines variant (from Check2 / initsound)
  const variantByte = buf[11];

  // ── Resolve data pointers ─────────────────────────────────────────────────
  const ptrs = resolveDataPointers(buf);
  let instruments: InstrumentConfig[];

  if (ptrs) {
    const { ptrDA, ptrE2, ptrD6 } = ptrs;

    // Variant stride info (for future pattern decoding):
    // 0x18 → 0x130 (304 bytes), 0x10+nonzero → 0x68 (104), 0x10+zero → 0x62 (98)
    // Refine 0x10 variant: check if byte at (ptrDA + 0x10) is zero
    // ASM in initsound/lbC0003B6: MOVE.L (lbL0000DA,PC),A0; TST.B ($10,A0)
    if (variantByte === 0x10 && ptrDA + 0x10 < buf.length) {
      // voiceStride = buf[ptrDA + 0x10] !== 0 ? 0x68 : 0x62;
    }

    instruments = extractSamples(buf, ptrDA, ptrE2, ptrD6);
  } else {
    instruments = makePlaceholderInstruments(4);
  }

  if (instruments.length === 0) {
    instruments = makePlaceholderInstruments(4);
  }

  // ── Empty pattern (placeholder — UADE handles actual audio) ──────────────
  const emptyRows = Array.from({ length: 64 }, () => ({
    note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
  }));

  const pattern = {
    id: 'pattern-0',
    name: 'Pattern 0',
    length: 64,
    channels: Array.from({ length: 4 }, (_, ch) => ({
      id: `channel-${ch}`,
      name: `Channel ${ch + 1}`,
      muted: false,
      solo: false,
      collapsed: false,
      volume: 100,
      pan: ch === 0 || ch === 3 ? -50 : 50,
      instrumentId: null,
      color: null,
      rows: emptyRows,
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const,
      sourceFile: filename,
      importedAt: new Date().toISOString(),
      originalChannelCount: 4,
      originalPatternCount: 1,
      originalInstrumentCount: instruments.length,
    },
  };

  // Smoke validation
  if (instruments.length === 0) console.warn('[SunTronic] no instruments extracted');

  const song: TrackerSong = {
    name: `${moduleName} [SunTronic]`,
    format: 'SunTronic' as TrackerFormat,
    patterns: [pattern],
    instruments,
    songPositions: [0],
    songLength: 1,
    restartPosition: 0,
    numChannels: 4,
    initialSpeed: 6,
    initialBPM: 125,
    linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    // The score is read by nuade's replayer port in WASM (parseSunTronicSong). Until then, and for a rip that port or
    // the grid check refuses, the grid is empty, and an empty editable grid over a playing song is a false statement:
    // the song opens in the scope view with the reason.
    gridUnmatchedReason: sunRawReason('its replayer build is not one the decoder knows'),
  };

  // Smoke validation
  if (song.patterns.length === 0) console.warn('[SunTronic] no patterns extracted');
  if (song.instruments.length === 0) console.warn('[SunTronic] no instruments extracted');

  return song;
}

const sunRawReason = (why: string): string =>
  `this SunTronic file is a raw rip of an early replayer generation; ${why}, so no pattern data is shown`;

/**
 * Any SunTronic module. A raw rip gets its patterns from nuade's port of its replayer; one that port does not know, or
 * whose grid does not come out as the replayer plays it, keeps the empty grid and says why.
 */
export async function parseSunTronicSong(
  buffer: ArrayBuffer,
  filename: string,
  companionFiles?: Map<string, ArrayBuffer>,
  tunes?: FileSubsongs,
): Promise<TrackerSong> {
  const song = parseSunTronicFile(buffer, filename, companionFiles, tunes);
  const bytes = new Uint8Array(buffer);
  if (!isSunTronicRawRip(bytes)) return song;
  const walk = sunWalkIn(await nuadeImportModule(), bytes);
  if (!walk) return song;
  try {
    return { ...song, ...sunRawGrid(walk, bytes, filename), gridUnmatchedReason: undefined };
  } catch (err) {
    return { ...song, gridUnmatchedReason: sunRawReason(err instanceof Error ? err.message : String(err)) };
  }
}

// ── SunTronic V1.3 (Delirium generation) ───────────────────────────────────
//
// Real score decode per thoughts/shared/research/2026-07-13_suntronic-v13-score-layout.md
// via the SunTronicV13 codec. Editable grid follows the Rob Hubbard recipe
// (docs/FORMAT_COMMAND_STREAM_GRID.md): carrier-less display patterns +
// off-grid blockRows/blockRawBytes carriers on the variable layout.

/** Rows of the one empty pattern a song without a grid carries. */
const V13_EMPTY_ROWS = 64;
const V13_SAMPLE_RATE = 8287;

const emptyV13Cell = (): TrackerCell => ({
  note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
});

/** Case-insensitive basename lookup: try `name` then `name.x`. */
function findV13Companion(
  companionFiles: Map<string, ArrayBuffer> | undefined,
  name: string,
): ArrayBuffer | null {
  if (!companionFiles) return null;
  const want = new Set([name.toLowerCase(), `${name.toLowerCase()}.x`]);
  for (const [key, data] of companionFiles) {
    const base = (key.split('/').pop() ?? key).toLowerCase();
    if (want.has(base)) return data;
  }
  return null;
}

/** Build instruments: sampled records (companion PCM) then synth placeholders. */
function buildV13Instruments(
  score: SunV13Score,
  companionFiles: Map<string, ArrayBuffer> | undefined,
): InstrumentConfig[] {
  const instruments: InstrumentConfig[] = [];

  for (let i = 0; i < score.sampledInstruments.length; i++) {
    const rec = score.sampledInstruments[i];
    const name = score.instrumentNames[rec.slotIndex] ?? '';
    const data = findV13Companion(companionFiles, name);
    const byteLen = rec.lengthWords * 2;
    if (data && data.byteLength > 0) {
      const pcm = new Uint8Array(data).slice(0, byteLen > 0 ? byteLen : undefined);
      const loopStart = rec.loopStartWords * 2;
      const loopEnd = rec.loopLenWords > 1 ? (rec.loopStartWords + rec.loopLenWords) * 2 : 0;
      instruments.push(createSamplerInstrument(
        i + 1, name, pcm, 64, V13_SAMPLE_RATE, loopStart, loopEnd,
      ));
    } else {
      console.warn(`[SunTronic V1.3] instrument file missing: ${name} (instr/ sidecar not provided)`);
      instruments.push({
        id: i + 1, name, type: 'synth' as const,
        synthType: 'Synth' as const, effects: [], volume: 0, pan: 0,
        loadError: `sample file missing: ${name}`,
      } as InstrumentConfig);
    }
  }

  const numSampled = score.sampledInstruments.length;
  for (let i = 0; i < score.synthInstrumentCount; i++) {
    const rec = score.synthInstruments[i];
    // Decode the SunTronic synth record into a native SunTronicSynth voice so
    // auditioning plays THIS instrument (SunTronicVoiceRenderer) rather than
    // falling through to whole-module UADE playback. Song playback still routes
    // to UADE via uadeEditableFileData (suppressNotes), so the two don't double.
    instruments.push({
      id: numSampled + i + 1,
      // Derive a descriptive name from the decoded synthesis type + arp/vibrato
      // presence (the format stores no name for synth records). Falls back to a
      // bare `Synth N` for slots that don't decode.
      name: '',
      type: 'synth' as const,
      synthType: rec ? ('SunTronicSynth' as const) : ('Synth' as const),
      sunTronic: rec ? sunSynthToConfig(rec) : undefined,
      effects: [], volume: 0, pan: 0,
      // A synth slot with no decodable record is a silent placeholder — flag it
      // the same way as a missing sample so the list shows why it makes no sound.
      loadError: rec ? undefined : `synth instrument ${i + 1} could not be decoded`,
    } as InstrumentConfig);
  }

  // The module stores sampled and synth records in two tables: two banks.
  for (const inst of instruments) {
    inst.metadata = { ...inst.metadata, bank: inst.id <= numSampled ? 'sample' : 'synth' };
  }

  return instruments.length > 0 ? instruments : makePlaceholderInstruments(4);
}

/**
 * Walk one voice through a tune's sequence: one list of display cells per position, holding the notes as the blocks
 * store them (the position's transpose is play-time only, see playTranspose below).
 *
 * `rowsPerPosition` is what the replayer plays of each position (its walk), so row-count commands and the end of the
 * song need no second reading here.
 *
 * Each cell is a full TrackerCell produced by decodeSunGroup: note, instrument,
 * up to 6 FX columns, and sunRaw carrier. Ghost notes (arps/glides/effects that
 * play under the native player but were invisible) are now visible grid cells.
 */
function walkV13Voice(
  score: SunV13Score,
  voice: number,
  poolRowIndex: Map<number, { blockIndex: number; rowInBlock: number }>,
  subsong: number,
  rowsPerPosition: readonly number[],
): TrackerCell[][] {
  const h1 = score.h1;
  // Variant-dependent operand widths — MUST match the audio player's controlOpcode,
  // or this walk desyncs from the stream and drops later notes. See SunCmdWidths.
  const widths = { arpShift: score.arpShift, volSlideRateFromStream: score.volSlideRateFromStream };
  let curInstr = 0;
  const numSampled = score.sampledInstruments.length;

  return rowsPerPosition.map((rowCount, positionIndex) => {
    const cells: TrackerCell[] = [];
    const ptr = score.subsongs[subsong].entries[positionIndex].trackPtrs[voice];
    const fp = score.blockIndexByOffset.get(ptr) ?? -1;
    if (fp < 0 || ptr >= h1.length) {
      return Array.from({ length: rowCount }, emptyV13Cell);
    }
    let pos = ptr;
    for (let r = 0; r < rowCount; r++) {
      // Cursor offset at the START of this group — the byte the pool row-index
      // is keyed on. Capture before decodeSunGroup advances `pos`.
      const groupStart = pos;
      // Delegate the per-group item walk to decodeSunGroup (single source of
      // truth for note/instrument/FX decode). Thread curInstr forward across
      // groups of the whole voice.
      const decoded = decodeSunGroup(h1, pos, 0, curInstr, numSampled, widths);
      curInstr = decoded.curInstr;
      pos = decoded.nextPos;

      // Stamp provenance so edits route back to the pool block. A position can
      // reuse a SHORT block (e.g. rowCount=1) yet play more rows: the
      // cursor flows past the block end into the FOLLOWING pool blocks. The old
      // guard `r < blocks[fp].rowCount` stamped only the rows inside the start
      // block, leaving every overflow row unprovenanced → played + visible but
      // uneditable/un-reprojectable (the "ghost note" gap). Resolve the TRUE
      // owning (block, row) from the cursor offset via the pool row-index.
      const prov = poolRowIndex.get(groupStart);
      if (prov) {
        decoded.cell.sunBlockIndex = prov.blockIndex;
        decoded.cell.sunRowInBlock = prov.rowInBlock;
        decoded.cell.sunPosition = positionIndex;
      }

      cells.push(decoded.cell);
    }
    return cells;
  });
}

/** Parse a SunTronic V1.3 Delirium module into an editable TrackerSong. */
function parseSunTronicV13File(
  buffer: ArrayBuffer,
  filename: string,
  companionFiles?: Map<string, ArrayBuffer>,
  tunes?: FileSubsongs,
): TrackerSong {
  const buf = new Uint8Array(buffer);
  const score = parseSunTronicV13Score(buf);

  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName.replace(/\.(src|pc|sun|tsm)$/i, '') || baseName;

  const instruments = buildV13Instruments(score, companionFiles);

  // ── display grid: one pattern per sequence position, as long as the replayer plays it ──
  const subsong = tunes && score.subsongs[tunes.current] ? tunes.current : 0;
  const entries = score.subsongs[subsong]?.entries ?? [];
  let walk: SunSongWalk | null = null;
  let unmatched: string | null = null;
  try {
    walk = walkSunTronic(score, { subsong });
  } catch (err) {
    unmatched = `the replayer could not walk the song: ${err instanceof Error ? err.message : String(err)}`;
  }
  const rowsPerPosition: number[] = [];
  for (const g of walk?.voices[0] ?? []) {
    if (g.position < entries.length) rowsPerPosition[g.position] = (rowsPerPosition[g.position] ?? 0) + 1;
  }
  // Pool row-index maps each group-start offset → its owning (block, row) so a
  // voice that flows past a short block into following blocks still stamps the
  // correct provenance on every played row (SunTronic ghost-note fix).
  const poolRowIndex = buildPoolRowIndex(score);
  const voices = [0, 1, 2, 3].map((v) => walkV13Voice(score, v, poolRowIndex, subsong, rowsPerPosition));

  // SunTronic groups stack up to 6 effects per row (effTyp..effTyp6). The grid
  // renders `channelMeta.effectCols` columns per channel — without it the editor
  // shows a single effect column and every extra FX is invisible/uneditable.
  // Size each voice to the highest effect slot it actually uses (min 1).
  const voiceEffectCols = voices.map((v) => {
    let cols = 1;
    for (const c of v.flat()) {
      if ((c.effTyp6 ?? 0) !== 0) { cols = 6; break; }
      if ((c.effTyp5 ?? 0) !== 0) cols = Math.max(cols, 5);
      else if ((c.effTyp4 ?? 0) !== 0) cols = Math.max(cols, 4);
      else if ((c.effTyp3 ?? 0) !== 0) cols = Math.max(cols, 3);
      else if ((c.effTyp2 ?? 0) !== 0) cols = Math.max(cols, 2);
    }
    return cols;
  });
  // A song the replayer walks no row of keeps one empty pattern (the notice path below).
  const patternLengths = rowsPerPosition.length > 0 ? rowsPerPosition : [V13_EMPTY_ROWS];

  const patterns = patternLengths.map((length, p) => ({
    id: `pattern-${p}`,
    name: `Pattern ${p}`,
    length,
    channels: Array.from({ length: 4 }, (_, ch) => ({
      id: `channel-${ch}`,
      name: `Channel ${ch + 1}`,
      muted: false,
      solo: false,
      collapsed: false,
      volume: 100,
      pan: ch === 0 || ch === 3 ? -50 : 50,
      instrumentId: null,
      color: null,
      channelMeta: { importedFromMOD: false, effectCols: voiceEffectCols[ch] },
      rows: voices[ch][p] ?? Array.from({ length }, emptyV13Cell),
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const,
      sourceFile: filename,
      importedAt: new Date().toISOString(),
      originalChannelCount: 4,
      originalPatternCount: patternLengths.length,
      originalInstrumentCount: instruments.length,
    },
  }));

  // ── variable layout: honest REAL file offsets + byte-exact carriers ──
  const filePatternAddrs = score.blocks.map((b) => score.h1FileOffset + b.h1Offset);
  const filePatternSizes = score.blocks.map((b) => b.byteSize);
  const blockRawBytes = score.blocks.map((b) =>
    buf.slice(score.h1FileOffset + b.h1Offset, score.h1FileOffset + b.h1Offset + b.byteSize));

  // Decode each block at transpose=0 (raw pitch). Single source of truth —
  // decodeSunBlockPool owns the pool decode logic (sunNativeData.ts).
  const blockRows: TrackerCell[][] = decodeSunBlockPool(score);
  const native = buildSunTronicNativeData(score, blockRows, subsong);
  const trackMap = patternLengths.map((_, p) => [...(native.positions[p]?.blockIndex ?? [-1, -1, -1, -1])]);

  // Build encoder with this song's variant-dependent widths and sampled count.
  // Cells with sunRaw go out verbatim; a cell whose edit cleared it is re-encoded
  // via encodeSunGroup.
  const layoutWidths: SunCmdWidths = {
    arpShift: score.arpShift,
    volSlideRateFromStream: score.volSlideRateFromStream,
  };
  const layoutNumSampled = score.sampledInstruments.length;
  const layoutEncoder = makeSunTronicV13Encoder(layoutWidths, layoutNumSampled);

  const uadeVariableLayout: UADEVariablePatternLayout = {
    formatId: 'sunTronic',
    numChannels: 4,
    numFilePatterns: score.blocks.length,
    rowsPerPattern: patternLengths,
    moduleSize: buffer.byteLength,
    encoder: layoutEncoder,
    filePatternAddrs,
    filePatternSizes,
    trackMap,
    blockRows,
    blockRawBytes,
    // The position's transpose, in period-table steps (soundedGridNote); the cells hold the block's own note.
    playTranspose: (pattern, _row, channel) => native.positions[pattern]?.transpose[channel] ?? 0,
  };

  const song: TrackerSong = {
    name: `${moduleName} [SunTronic V1.3]`,
    format: 'SunTronic' as TrackerFormat,
    patterns,
    instruments,
    songPositions: patterns.map((_, i) => i),
    songLength: patterns.length,
    restartPosition: 0,
    numChannels: 4,
    initialSpeed: 6,
    initialBPM: 125,
    linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    uadeVariableLayout,
    sunTronicNative: native,
    ...(tunes ? fileSubsongsField({ ...tunes, current: subsong }) : {}),
  };

  if (song.patterns.length === 0) console.warn('[SunTronic V1.3] no patterns extracted');

  // The grid is the replayer's walk or it is not shown (owner, 2026-10-06: no guessed
  // grids). The walk shares one row index across voices only while the voices share a
  // row clock; a song whose voices do not (per-voice speed) opens in the scope view with
  // the reason recorded, and carries no editable grid.
  if (walk) {
    unmatched = sunWalkClockSkew(walk).reason;
    // Speed = the vblanks the replayer spends on a row (voice 1's decode steps), not a default.
    const base = walk.voices[0];
    const rowLengths = base.slice(1).map((g, i) => g.step - base[i].step);
    if (rowLengths.length > 0) song.initialSpeed = rowLengths[0];
    const lengths = [...new Set(rowLengths)].sort((x, y) => x - y);
    if (!unmatched && lengths.length > 1) {
      // The speed commands in the cells must give every row the time the replayer gives it.
      const ticks = timeOrderPositions(song).rowTicks.flat();
      const agree = ticks.length === base.length && base.every((g, i) => ticks[i] === g.step - base[0].step);
      if (!agree) unmatched = `the row length changes during the song (${lengths.join(', ')} vblanks) and the commands in the grid do not show where`;
    }
    // A stored pitch outside the replayer's 72-entry table has no note and would show as an empty cell.
    const typedNote = (g: SunWalkGroup): number | undefined => {
      const last = g.notes.filter((n) => n.fired).pop();
      return last && sunPitchToNote((last.pitch + g.transpose) & 0xff);
    };
    const unnamed = walk.voices.flat().filter((g) => typedNote(g) === 0).length;
    if (!unmatched && unnamed > 0) {
      unmatched = `${unnamed} notes are written outside the replayer's period table`;
    }
    // Every note the replayer fires must sit in the grid at its row (measured against UADE:
    // sunTronicTickExactUade.test.ts); a song where one does not is not shown.
    const missing = walk.voices.reduce((count, groups, ch) => {
      const rows = song.songPositions.flatMap((p) => song.patterns[p].channels[ch].rows);
      return count + groups.filter((g, r) => {
        const typed = typedNote(g);
        return typed !== undefined && rows[r]?.note !== typed;
      }).length;
    }, 0);
    if (!unmatched && missing > 0) unmatched = `${missing} notes the replayer plays are not at their row in the grid`;
    if (!unmatched && rowsPerPosition.length === 0) unmatched = 'the replayer plays no row of this song';
  }
  if (unmatched) {
    console.warn(`[SunTronic V1.3] ${filename}: no grid - ${unmatched}`);
    const rows = Array.from({ length: V13_EMPTY_ROWS }, emptyV13Cell);
    song.patterns = [{
      ...patterns[0],
      id: 'pattern-0', name: 'Pattern 0', length: V13_EMPTY_ROWS,
      channels: patterns[0].channels.map((c) => ({ ...c, rows: rows.map((r) => ({ ...r })) })),
    }];
    song.songPositions = [0];
    song.songLength = 1;
    delete song.uadeVariableLayout;
    delete song.sunTronicNative;
    song.gridUnmatchedReason = unmatched;
  } else if (walk) {
    // The playhead counts UADE's player interrupts. The walk counts its vblanks from 1, and its vblank 1 is the
    // second interrupt (measured: sunTronicPlayheadFollowsUade.test.ts), so row 0 starts `step` interrupts in.
    song.uadePlayerTickGrid = true;
    song.uadePlayerFirstTick = walk.voices[0][0]?.step ?? 1;
  }
  return song;
}
