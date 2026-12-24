/**
 * DesireParser.ts — Desire Amiga music format (DSR.*) native parser
 *
 * Desire is an Amiga music format by Dentons, adapted for EaglePlayer by Wanted Team.
 * The module file is a compiled 68k executable containing both player code and music
 * data in a single self-contained file.
 *
 * Detection (from UADE Desire_v1.asm, DTP_Check2 routine):
 *   1. File size must be > 2500 bytes.
 *   2. Check 4 consecutive longs of 0x00010101 starting at offset 8, spaced 16 bytes
 *      apart: offsets 8, 24, 40, 56.
 *   3. Scan forward from offset 72 for up to 400 bytes looking for the word 0x49FA.
 *      When found, verify the following bytes:
 *        - skip 2 bytes (addq.l #2, A0 after cmp.w post-increment)
 *        - long at +0: 0x45F900DF
 *        - long at +4: 0xF000357C
 *        - long at +8: 0x00FF009E
 *        - word at +12: 0x41FA
 *        - word at +14: relative offset that, when added to the current position
 *          (A0 after the word read), makes A0 equal to the file base (A2=0).
 *          That means u16BE(buf, pos+14) interpreted as signed and added to
 *          (foundPos + 16) must equal 0.
 *
 * Single-file format: player code + music data + samples all in one binary blob.
 * The grid is decoded in desireGrid.ts; UADE or nuade plays the module.
 *
 * Reference: third-party/uade-3.05/amigasrc/players/wanted_team/Desire/src/Desire_v1.asm
 * Reference parsers: DaveLoweParser.ts, JeroenTelParser.ts
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig } from '@/types';
import type { UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { fileSubsongsField } from '@/lib/import/fileSubsongs';
import { createSamplerInstrument } from './AmigaUtils';
import { buildDesireGrid, desireFirstAudible, desirePlayedInstruments, DESIRE_FIRST_TICK, DESIRE_FIRST_TUNE, DESIRE_ROWS_PER_PATTERN, locateDesire } from './desireGrid';
import { EFFECT_SLOTS } from './paulRobothamGrid';

// ── Constants ───────────────────────────────────────────────────────────────

/** Minimum file size enforced by the Check2 routine (ble.b Return if <= 2500). */
const MIN_FILE_SIZE = 2501;

/** What Paula plays for a length register of 0. */
const PAULA_ZERO_LENGTH_WORDS = 65536;

// ── Binary helpers ──────────────────────────────────────────────────────────

function u16BE(buf: Uint8Array, off: number): number {
  return ((buf[off] << 8) | buf[off + 1]) >>> 0;
}

function s16BE(buf: Uint8Array, off: number): number {
  const v = (buf[off] << 8) | buf[off + 1];
  return v < 0x8000 ? v : v - 0x10000;
}

function u32BE(buf: Uint8Array, off: number): number {
  return (((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0);
}

// ── Format detection ────────────────────────────────────────────────────────

/**
 * Return true if the buffer is a Desire format module.
 *
 * Mirrors the DTP_Check2 routine from Desire_v1.asm exactly:
 *
 *   1. File > 2500 bytes.
 *   2. Four longs of 0x00010101 at offsets 8, 24, 40, 56.
 *   3. Scan offset 72..471 for word 0x49FA; when found verify the magic sequence
 *      that follows, ending with a relative back-reference to the file base.
 */
export function isDesireFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  const buf = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);

  // Step 1 — minimum file size
  if (buf.length < MIN_FILE_SIZE) return false;

  // Step 2 — four longs of 0x00010101 at offsets 8, 24, 40, 56
  // Assembly: addq.l #8,A0; loop 4 times (D1=3,dbf): cmp.l #$00010101,(A0); lea 16(A0),A0
  for (let i = 0; i < 4; i++) {
    const off = 8 + i * 16;
    if (off + 3 >= buf.length) return false;
    if (u32BE(buf, off) !== 0x00010101) return false;
  }

  // After the loop A0 = 8 + 4*16 = 72; A1 = A0 + 400 = 472
  // Step 3 — scan [72..472) for word 0x49FA
  // Assembly: cmp.w #$49FA,(A0)+ — post-increments A0 by 2 on each iteration
  const scanStart = 72;
  const scanEnd = 472; // exclusive upper bound (A0 must be < A1=472 when checked)

  for (let pos = scanStart; pos < scanEnd; pos += 2) {
    if (pos + 1 >= buf.length) return false;
    if (u16BE(buf, pos) !== 0x49FA) continue;

    // Found 0x49FA at pos. Assembly then does:
    //   (A0)+ already consumed the word, so A0 = pos+2
    //   addq.l #2,A0  →  A0 = pos+4
    //   cmp.l #$45F900DF,(A0)+  →  check [pos+4..pos+7], A0 = pos+8
    //   cmp.l #$F000357C,(A0)+  →  check [pos+8..pos+11], A0 = pos+12
    //   cmp.l #$00FF009E,(A0)+  →  check [pos+12..pos+15], A0 = pos+16
    //   cmp.w #$41FA,(A0)+      →  check [pos+16..pos+17], A0 = pos+18
    //   add.w (A0),A0           →  A0 += s16(pos+18); A0 = pos+18 + s16(pos+18)
    //   cmp.l A0,A2             →  require A0 == A2 == file_base (absolute address 0 in our model)
    //
    // In our relative offset model (A2 = buf+0, all offsets relative to buf start):
    //   The final A0 value in absolute Amiga memory would be:
    //     fileBase + pos + 18 + s16(pos+18)  (the add.w uses the current word then A0 points past it)
    //   Wait — add.w (A0),A0 reads at A0=pos+18, adds to A0, giving pos+18+s16.
    //   Then cmp.l A0,A2: A0 must equal A2 = fileBase.
    //   So: fileBase + (pos+18) + s16(buf, pos+18) == fileBase
    //   →  (pos+18) + s16(buf, pos+18) == 0  (relative to file base)
    //   →  s16(buf, pos+18) == -(pos+18)

    if (pos + 19 >= buf.length) return false;

    if (u32BE(buf, pos + 4) !== 0x45F900DF) continue;
    if (u32BE(buf, pos + 8) !== 0xF000357C) continue;
    if (u32BE(buf, pos + 12) !== 0x00FF009E) continue;
    if (u16BE(buf, pos + 16) !== 0x41FA) continue;

    // Back-reference check: pos+18 + s16(buf, pos+18) == 0
    const rel = s16BE(buf, pos + 18);
    if ((pos + 18 + rel) !== 0) continue;

    // All checks passed
    return true;
  }

  return false;
}

// ── Main parser ─────────────────────────────────────────────────────────────

/**
 * Parse a Desire module file into a TrackerSong.
 *
 * The module is a compiled 68k executable: desireGrid.ts finds its tables and reads one tune's voice tracks into the
 * editable grid. UADE or nuade plays the module.
 *
 * @param buffer   Raw file bytes (ArrayBuffer)
 * @param filename Original filename (used to derive the module name)
 * @param subsong  0-based tune the user picked, else the first that sounds
 */
export function parseDesireFile(buffer: ArrayBuffer, filename: string, subsong?: number): TrackerSong {
  const buf = new Uint8Array(buffer);

  if (!isDesireFormat(buf)) {
    throw new Error('Not a Desire module');
  }

  // ── Module name from filename ─────────────────────────────────────────────

  const baseName = filename.split('/').pop() ?? filename;
  // Strip "DSR." prefix (case-insensitive)
  const moduleName = baseName.replace(/^dsr\./i, '').replace(/\.dsr$/i, '') || baseName;

  const tables = locateDesire(buf);
  if (!tables) throw new Error('[DesireParser] the voice tracks of this module could not be read');

  // ── Samples: every entry of the replayer's instrument tables, so each number in the grid can be selected ──

  let playedSet: Set<number> | null = null;
  const played = (): Set<number> => (playedSet ??= desirePlayedInstruments(buf, tables));
  const instruments: InstrumentConfig[] = Array.from({ length: tables.samples }, (_, i) => {
    const start = (u16BE(buf, tables.sampleOffsets + i * 2) << tables.sampleShift) + tables.sampleSkip;
    // The replayer writes the length word to AUDxLEN as it is, and Paula plays 65536 words for a 0 (batmanreturns: the
    // first pass of instrument 8 is the rest of the module's samples). A 0 no tune plays is an empty slot.
    const words = (u16BE(buf, tables.sampleLengths + i * 2) - tables.lengthTrim) & 0xffff;
    const length = (words || (played().has(i) ? PAULA_ZERO_LENGTH_WORDS : 0)) * 2;
    if (length > 0 && start < buf.length) return createSamplerInstrument(i + 1, '', buf.slice(start, start + length), 64, 8287, 0, 0);
    return { id: i + 1, name: '', type: 'synth' as const, synthType: 'Synth' as const, effects: [], volume: 0, pan: 0 } as InstrumentConfig;
  });

  // ── Editable grid: the four voice tracks of one tune (desireGrid.ts) ──

  const current = subsong ?? desireFirstAudible(buf, tables);
  const grid = buildDesireGrid(buf, filename, current);
  if (!grid) throw new Error('[DesireParser] the voice tracks of this module could not be read');
  const R = DESIRE_ROWS_PER_PATTERN;
  const at = (it: { voice: number; row: number }) => ({ pattern: Math.floor(it.row / R), channel: it.voice, row: it.row % R });

  return {
    name: `${moduleName} [Desire]`,
    format: 'MOD' as TrackerFormat,
    patterns: grid.patterns,
    instruments,
    songPositions: grid.patterns.map((_, i) => i),
    songLength: grid.patterns.length,
    restartPosition: Math.max(0, grid.loopRow) / R,
    numChannels: 4,
    // One grid row is the tracks' common duration step (player ticks); the playhead counts the player's interrupts.
    initialSpeed: grid.ticksPerRow,
    initialBPM: 125,
    linearPeriods: false,
    uadePlayerTickGrid: true,
    uadePlayerFirstTick: DESIRE_FIRST_TICK,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    ...fileSubsongsField({ count: tables.songs, current, fileName: filename, engineFirst: DESIRE_FIRST_TUNE }),
    uadeVariableLayout: {
      formatId: 'desire',
      numChannels: 4,
      numFilePatterns: 0,
      rowsPerPattern: R,
      moduleSize: buffer.byteLength,
      encoder: { formatId: 'desire', encodePattern: () => new Uint8Array(0) },
      filePatternAddrs: [],
      filePatternSizes: [],
      trackMap: grid.patterns.map(() => [-1, -1, -1, -1]),
      // A loop body and a track named twice are stored once: an edit shows at every play.
      propagateSharedCells: true,
      noteBytes: grid.placements.map((pl) => ({ ...at(pl), offset: pl.off, note: pl.gridNote, transpose: pl.shift, instrument: Math.max(0, pl.inst + 1) })),
      columnBytes: [
        ...grid.placements.filter((pl) => pl.note && pl.instOff >= 0).map((pl) => ({ ...at(pl), offset: pl.instOff, fields: ['instrument' as const] })),
        ...grid.effects.map((fx) => ({ ...at(fx), offset: fx.offset, fields: [EFFECT_SLOTS[fx.slot][1]] })),
      ],
    } as UADEVariablePatternLayout,
  };
}
