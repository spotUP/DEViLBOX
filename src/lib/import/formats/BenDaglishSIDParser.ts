/**
 * BenDaglishSIDParser.ts — Ben Daglish SID Amiga music format (BDS.*) native parser
 *
 * Ben Daglish SID is a 3-voice variant of the Ben Daglish player, using SID-style
 * synthesis on the Amiga. Files are identified by a distinctive header structure.
 *
 * Detection (from UADE "Benn Daglish SID_v2.asm", EP_Check3 / DTP_Check1 routine):
 *   The format uses both Check1 (requires DeliTracker base) and Check3 (data check):
 *     1. u32BE(buf, 0) == 0x000003F3  (Amiga HUNK_HEADER magic)
 *     2. buf[20] != 0                 (loading-into-chip-ram check: must be non-zero)
 *     3. u32BE(buf, 32) == 0x70FF4E75 (at offset 32: "moveq #-1,d0 / rts")
 *     4. u32BE(buf, 36) == 0x44414749 ('DAGI' — part of 'DAGLISH!')
 *     5. u32BE(buf, 40) == 0x4953482E  ('' remainder + '!')
 *        NOTE: ASM uses 'DAGL' then 'ISH!' so full string is "DAGLISH!"
 *     6. u32BE(buf, 44) != 0          (interrupt pointer non-zero)
 *     7. u32BE(buf, 48) != 0          (audio interrupt pointer non-zero)
 *     8. u32BE(buf, 52) != 0          (InitSong pointer non-zero)
 *     9. u32BE(buf, 56) != 0          (subsongs count non-zero)
 *
 *   Note: the assembly reads "DAGL" + "ISH!" as two separate 4-byte comparisons.
 *   The combined 8-byte signature at offset 36..43 is "DAGLISH!".
 *
 * Prefix (case-sensitive in eagleplayer.conf): BDS
 * UADE eagleplayer.conf: BenDaglishSID  prefixes=BDS
 * Voices: 3 (SID-style 3-voice synthesis)
 *
 * The grid: nuade's loader (nw_bds_layout) finds the order lists and the track table; benDaglishSIDGrid.ts decodes
 * every track into byte-exact carrier rows and lays the three voices on one tick timeline
 * (docs/FORMAT_COMMAND_STREAM_GRID.md). Each note cell is paired with its note byte (`noteBytes`) for
 * BenDaglishSIDExporter. Playback is the vendored player, never this grid.
 *
 * Reference:
 *   third-party/uade-3.05/amigasrc/players/wanted_team/BennDaglishSID/Benn Daglish SID_v2.asm
 * Reference parsers: BenDaglishParser.ts
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern } from '@/types';
import { noteToPeriod } from '@/lib/amiga/periodNotes';
import { samplerInstrumentsOf, type NuadeSongSample } from '@/engine/nuade/nuadeSongSamples';
import type { UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { benDaglishSIDEncoder } from '@/engine/uade/encoders/BenDaglishSIDEncoder';
import { bdsLayout } from '@/engine/nuade/nuadeBdsLayout';
import { buildBdsGrid, BDS_ROWS_PER_PATTERN } from './benDaglishSIDGrid';

// ── Constants ───────────────────────────────────────────────────────────────

const MIN_FILE_SIZE = 60; // need at least through offset 56+4

// ── Binary helpers ──────────────────────────────────────────────────────────

function u32BE(buf: Uint8Array, off: number): number {
  return (
    ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0
  );
}

// ── Instruments ─────────────────────────────────────────────────────────────

const INSTRUMENT_COMMANDS = 16;
const MAP_VOICE_STRIDE = 8;
const VOICES = 3;
const INSTRUMENT_BYTES = 9;
const HUNK_PLAY = 12; // hunk offset of the long that holds the tick routine's offset
const HUNK_INIT = 20; // and of the init routine's

/** Hunk offset of the first match of `pattern` (words, null = any) from `from` on, or -1. */
function findWords(hunk: Uint8Array, from: number, pattern: (number | null)[]): number {
  for (let at = from; at + 2 * pattern.length <= hunk.length; at += 2) {
    if (pattern.every((w, i) => w === null || ((hunk[at + 2 * i] << 8) | hunk[at + 2 * i + 1]) === w)) return at;
  }
  return -1;
}

/**
 * The sounds of the 16 instrument commands, as bds_driver.c select_instrument and set_pitch play them. `samples` is
 * indexed by instrument record; the map the song starts with leads from a command to its record. A shorter copy of the
 * wave is played per octave with the same 12 periods, so the octave 0 wave sounds every note when it is read faster by
 * (Paula period of grid note 1, played note 0) / (the driver's period of note 0).
 * Empty slots: a command the voices map to different records, a muted record, and the late driver's one-shot samples
 * (they play at a period of their own, and no late song is here to check that against).
 * shortcut: an order list can remap a command in mid song; the instrument keeps the sound the song starts with.
 */
function bdsInstruments(buf: Uint8Array, hunkStart: number, samples: (NuadeSongSample | null)[]): InstrumentConfig[] {
  const hunk = buf.subarray(hunkStart);
  // The two table references as bds_module.c locate_tables finds them.
  const mapUse = findWords(hunk, u32BE(hunk, HUNK_INIT), [0x43f9, null, null, 0x45f9, null, null, 0x303c, 0x0017]);
  const periodUse = findWords(hunk, u32BE(hunk, HUNK_PLAY), [0x41fa, null, 0x3230, 0x1000, 0x4240]);
  if (mapUse < 0 || periodUse < 0) return samplerInstrumentsOf(Array<null>(INSTRUMENT_COMMANDS).fill(null));
  const map = u32BE(hunk, mapUse + 8);
  const periods = periodUse + 2 + (((hunk[periodUse + 2] << 24) >> 16) | hunk[periodUse + 3]);
  const tuning = noteToPeriod(1) / ((hunk[periods] << 8) | hunk[periods + 1]);
  return samplerInstrumentsOf(Array.from({ length: INSTRUMENT_COMMANDS }, (_, command) => {
    if (command >= MAP_VOICE_STRIDE) return null; // reads into the map of the next voice
    const records = Array.from({ length: VOICES }, (_v, voice) => hunk[map + MAP_VOICE_STRIDE * voice + command]);
    if (records.some((r) => r !== records[0])) return null;
    const sample = samples[records[0] / INSTRUMENT_BYTES];
    return sample && sample.loopFrames > 0 ? sample : null;
  }), () => tuning);
}

// ── Format detection ────────────────────────────────────────────────────────

/**
 * Return true if the buffer passes the EP_Check3 detection algorithm
 * from Benn Daglish SID_v2.asm.
 *
 * When `filename` is supplied the basename is checked for the expected UADE
 * prefix (`BDS.`). The binary scan is always performed.
 *
 * @param buffer    Raw file bytes
 * @param filename  Original filename (optional; used for prefix check)
 */
export function isBenDaglishSIDFormat(buffer: ArrayBuffer, filename?: string): boolean {
  const buf = new Uint8Array(buffer);

  // ── Extension check (optional fast-reject) ───────────────────────────────
  // UADE eagleplayer.conf lists these with a "BDS" prefix convention, but in
  // practice the reference files use a ".bds" suffix (e.g. "chubbygristle.bds").
  if (filename !== undefined) {
    const base = (filename.split('/').pop() ?? filename).toLowerCase();
    if (!base.endsWith('.bds')) return false;
  }

  if (buf.length < MIN_FILE_SIZE) return false;

  // u32BE(buf, 0) == 0x000003F3 (Amiga HUNK_HEADER magic)
  if (u32BE(buf, 0) !== 0x000003f3) return false;

  // buf[20] != 0 (loading-into-chip check)
  if (buf[20] === 0) return false;

  // Advance to offset 32 (lea 32(A0),A0 in the ASM)
  // u32BE(buf, 32) == 0x70FF4E75: "moveq #-1,d0 / rts"
  if (u32BE(buf, 32) !== 0x70ff4e75) return false;

  // 'DAGL' at offset 36
  if (u32BE(buf, 36) !== 0x4441474c) return false; // 'DAGL'

  // 'ISH!' at offset 40
  if (u32BE(buf, 40) !== 0x49534821) return false; // 'ISH!'

  // interrupt pointer non-zero at offset 44
  if (u32BE(buf, 44) === 0) return false;

  // audio interrupt pointer non-zero at offset 48
  if (u32BE(buf, 48) === 0) return false;

  // InitSong pointer non-zero at offset 52
  if (u32BE(buf, 52) === 0) return false;

  // subsongs count non-zero at offset 56
  if (u32BE(buf, 56) === 0) return false;

  return true;
}

// ── Main parser ─────────────────────────────────────────────────────────────

/**
 * Parse a Ben Daglish SID module file into a TrackerSong.
 *
 * The format is a compiled 68k Amiga executable. Subsong 0 becomes a grid of `rowTicks` player ticks a row (speed).
 *
 * @param buffer   Raw file bytes (ArrayBuffer)
 * @param filename Original filename (used to derive module name)
 * @param samples  The waves of the module's instrument records (nuadeSongSamples); without them the instruments are empty
 */
export async function parseBenDaglishSIDFile(
  buffer: ArrayBuffer,
  filename: string,
  samples?: (NuadeSongSample | null)[] | null,
): Promise<TrackerSong> {
  const buf = new Uint8Array(buffer);

  if (!isBenDaglishSIDFormat(buffer, filename)) {
    throw new Error('Not a Ben Daglish SID module');
  }

  // ── Module name from filename ─────────────────────────────────────────────

  const baseName = filename.split('/').pop() ?? filename;
  // Strip ".bds" suffix (case-insensitive)
  let moduleName = baseName.replace(/\.bds$/i, '') || baseName;

  // ── Subsong count from header ─────────────────────────────────────────────
  //
  // u32BE at offset 56 = subsong count (validated non-zero by detection).
  // Clamp to a sane range (1..64) as a safety measure.

  const rawSubsongs = u32BE(buf, 56);
  const subsongCount = Math.min(Math.max(rawSubsongs, 1), 64);

  // ── Extract additional header pointers for metadata ───────────────────────
  //
  // +44: interrupt pointer
  // +48: audio interrupt pointer
  // +52: InitSong pointer

  const initSongPtr = u32BE(buf, 52);

  // ── Grid: nuade's loader finds the tables (nw_bds_layout), benDaglishSIDGrid.ts walks them ─────────────

  const layout = await bdsLayout(buf);
  const grid = layout && layout.orderLists.length > 0 ? buildBdsGrid(buf, layout, 0) : null;

  // ── Instruments: the 16 instrument commands (0x80..0x8F) of the tracks ────

  const instruments = layout && samples
    ? bdsInstruments(buf, layout.hunkStart, samples)
    : samplerInstrumentsOf(Array<null>(INSTRUMENT_COMMANDS).fill(null));

  const blankRow = () => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
  const rows = grid?.timeline[0].length ?? BDS_ROWS_PER_PATTERN;
  const patternCount = Math.max(1, Math.ceil(rows / BDS_ROWS_PER_PATTERN));
  const patterns: Pattern[] = Array.from({ length: patternCount }, (_, p) => {
    const length = Math.min(BDS_ROWS_PER_PATTERN, rows - p * BDS_ROWS_PER_PATTERN);
    return {
      id: `pattern-${p}`,
      name: `Pattern ${p}`,
      length,
      channels: Array.from({ length: 3 }, (_, ch) => ({
        id: `channel-${ch}`,
        name: `SID Voice ${ch + 1}`,
        muted: false,
        solo: false,
        collapsed: false,
        volume: 100,
        pan: ch === 0 ? -50 : ch === 1 ? 0 : 50,
        instrumentId: null,
        color: null,
        rows: Array.from({ length }, (_, r) => {
          const cell = grid?.timeline[ch][p * BDS_ROWS_PER_PATTERN + r];
          return cell ? { ...cell } : blankRow();
        }),
      })),
      importMetadata: {
        sourceFormat: 'MOD' as const,
        sourceFile: filename,
        importedAt: new Date().toISOString(),
        originalChannelCount: 3,
        originalPatternCount: patternCount,
        originalInstrumentCount: 16,
        subsongCount,
        initSongPtr,
      },
    };
  });

  // ── Display name ──────────────────────────────────────────────────────────

  let displayName = `${moduleName} [Ben Daglish SID]`;
  if (subsongCount > 1) {
    displayName += ` (${subsongCount} subsongs)`;
  }

  const song: TrackerSong = {
    name: displayName,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions: patterns.map((_, i) => i),
    songLength: patterns.length,
    restartPosition: 0,
    numChannels: 3,
    // a row is rowTicks player ticks at 50 Hz (BPM 125)
    initialSpeed: grid?.rowTicks ?? 1,
    initialBPM: 125,
    linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
  };
  if (!layout || !grid) {
    song.gridUnmatchedReason = 'nuade does not load this Ben Daglish SID module';
    return song;
  }

  const noteBytes: NonNullable<UADEVariablePatternLayout['noteBytes']> = [];
  for (let ch = 0; ch < 3; ch++) {
    grid.noteAt[ch].forEach((offset, row) => {
      if (offset < 0) return;
      noteBytes.push({
        pattern: Math.floor(row / BDS_ROWS_PER_PATTERN), channel: ch, row: row % BDS_ROWS_PER_PATTERN,
        offset, note: grid.timeline[ch][row].note,
      });
    });
  }
  song.uadePlayerTickGrid = true;
  song.uadeVariableLayout = {
    formatId: 'benDaglishSID',
    numChannels: 3,
    numFilePatterns: grid.filePatternAddrs.length,
    rowsPerPattern: patterns.map((p) => p.length),
    moduleSize: buf.length,
    encoder: benDaglishSIDEncoder,
    filePatternAddrs: grid.filePatternAddrs,
    filePatternSizes: grid.filePatternSizes,
    trackMap: patterns.map(() => [-1, -1, -1]),
    blockRows: grid.blockRows,
    noteBytes,
    propagateSharedCells: true,
  };
  return song;
}
