/**
 * MedleyParser.ts — Medley Amiga music format native parser
 *
 * Medley (also known as "PV Synth") is an Amiga music format by Paul van der Valk.
 * The UADE replay was adapted by mld (Andreas da Silva / Andi Silva).
 * Files are named with "MSO." prefix.
 *
 * Detection (from UADE amifilemagic.c line 83 and Medley.s DTP_Check2 routine):
 *   1. Bytes 0..3 must equal the ASCII string "MSOB" (4 bytes)
 *   2. The 68k player additionally follows a relative pointer at offset 4:
 *      addq.l #4,a0      ; a0 now points to buf+4
 *      add.l  (a0),a0    ; a0 = (buf+4) + u32BE(buf,4)  → targetOffset = 4 + relPtr
 *      move.w -2(a0),d0  ; subsong count word at (targetOffset - 2)
 *
 * From amifilemagic.c (line 83):
 *   "MSOB", "MSO",   / * Medley * /
 *
 * The "MSOB" magic is unique and sufficient for reliable detection.
 *
 * File prefix: "MSO."
 *
 * Single-file format: music data binary.
 * Actual audio playback is delegated to UADE.
 *
 * References:
 *   third-party/uade-3.05/src/frontends/common/amifilemagic.c (line 83)
 *   third-party/uade-3.05/amigasrc/players/medley/Medley.s (lines 39-52)
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern } from '@/types';
import type { UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { medleyEncoder } from '@/engine/uade/encoders/MedleyEncoder';
import { buildMedleyGrid, medleyInstrumentList, MEDLEY_ROWS_PER_PATTERN, MEDLEY_FIRST_TUNE, medleySubsongCount, medleyTables, medleyInstrumentType } from './medleyGrid';
import { chooseFileSubsong, fileSubsongFormatByKey, fileSubsongsField, type FileSubsongs } from '../fileSubsongs';

// ── Format detection ───────────────────────────────────────────────────────

/**
 * Return true if the buffer is a Medley module.
 *
 * Detection mirrors the DTP_Check2 routine from Medley.s and the
 * offset_0000_patterns entry from UADE amifilemagic.c:
 *   "MSOB" matched at byte offset 0
 *
 * The "MSOB" four-byte magic is the primary check. UADE's amifilemagic.c
 * uses only the four-byte magic; the assembly routine additionally follows
 * a relative pointer to read the subsong count, but format identification
 * requires only the magic match.
 */
export function isMedleyFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  const buf = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (buf.length < 8) return false;

  // bytes[0..3] == "MSOB" (0x4D 0x53 0x4F 0x42)
  return (
    buf[0] === 0x4d &&
    buf[1] === 0x53 &&
    buf[2] === 0x4f &&
    buf[3] === 0x42
  );
}

/** The one empty pattern of a module whose grid cannot be read. */
function emptyPattern(sourceFile: string): Pattern {
  return {
    id: 'pattern-0', name: 'Pattern 0', length: MEDLEY_ROWS_PER_PATTERN,
    channels: Array.from({ length: 4 }, (_, ch) => ({
      id: `channel-${ch}`, name: `Voice ${ch + 1}`, muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null,
      rows: Array.from({ length: MEDLEY_ROWS_PER_PATTERN }, () => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 })),
    })),
    importMetadata: {
      sourceFormat: 'MOD', sourceFile, importedAt: new Date().toISOString(), originalChannelCount: 4, originalPatternCount: 0, originalInstrumentCount: 0,
    },
  };
}

// ── Main parser ────────────────────────────────────────────────────────────

/**
 * Parse a Medley module file into a TrackerSong.
 *
 * Medley uses a proprietary binary format with an "MSOB" header followed by
 * a relative pointer (at offset 4) that the player resolves to locate the
 * subsong table.  The assembly performs:
 *   addq.l #4,a0      (advance past magic to offset 4)
 *   add.l  (a0),a0    (a0 = 4 + u32BE(buf,4) = targetOffset)
 *   move.w -2(a0),d0  (subsong count at targetOffset - 2)
 *
 * The grid is the walk of medleyGrid.ts. A module that walk cannot read opens empty with the reason in
 * gridUnmatchedReason. Playback is the vendored player, never this grid.
 *
 * @param buffer   Raw file bytes (ArrayBuffer)
 * @param filename Original filename (used to derive the module name)
 * @param subsong  Tune to draw (0-based registry index = song table entry - 1); absent, the first that sounds
 */
export async function parseMedleyFile(buffer: ArrayBuffer, filename: string, subsong?: number): Promise<TrackerSong> {
  const buf = new Uint8Array(buffer);

  if (!isMedleyFormat(buf)) {
    throw new Error('Not a Medley module');
  }

  // ── Module name from filename ─────────────────────────────────────────────

  const baseName = filename.split('/').pop() ?? filename;
  // Strip "MSO." prefix (case-insensitive) or ".ml" extension
  const moduleName =
    baseName.replace(/^mso\./i, '').replace(/\.ml$/i, '') || baseName;

  // ── Subsong count extraction ──────────────────────────────────────────────

  const subsongCount = Math.max(medleySubsongCount(buf), 1);

  const tunes: FileSubsongs = {
    ...(await chooseFileSubsong(fileSubsongFormatByKey('medley')!, buffer, filename, subsong)
      .catch((): FileSubsongs => ({ count: 1, current: 0, fileName: filename }))),
    engineFirst: MEDLEY_FIRST_TUNE,
  };
  const grid = buildMedleyGrid(buf, filename, tunes.current + MEDLEY_FIRST_TUNE);

  // One entry per filled instrument-table slot; id = the table index the stream's Instrument command and the grid cells use.
  // MedleySynth: the key plays the instrument on nuade's medley player itself (nuade-wasm patch 0002).
  const tables = medleyTables(buf);
  const instruments: InstrumentConfig[] = medleyInstrumentList(buf).map(({ number, name }) => ({
    id: number,
    name,
    type: 'synth' as const,
    synthType: 'MedleySynth' as const,
    metadata: { medleyInstrument: number, medleyInstrumentType: tables ? medleyInstrumentType(buf, tables, number) : null },
    effects: [],
    volume: 0,
    pan: 0,
  } as InstrumentConfig));
  const patterns = grid?.patterns ?? [];
  return {
    name: `${moduleName} [Medley]${subsongCount > 1 ? ` (${subsongCount} subsongs)` : ''}`,
    format: 'MOD' as TrackerFormat,
    patterns: patterns.length ? patterns : [emptyPattern(filename)],
    instruments,
    songPositions: patterns.length ? patterns.map((_, i) => i) : [0],
    songLength: Math.max(1, patterns.length),
    restartPosition: Math.max(0, (grid?.loopTick ?? 0) / MEDLEY_ROWS_PER_PATTERN),
    numChannels: 4,
    initialSpeed: 1,
    initialBPM: 125,
    linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    ...fileSubsongsField(tunes),
    ...(grid ? {
      uadePlayerTickGrid: true,
      uadeVariableLayout: {
        formatId: 'medley',
        numChannels: grid.voices,
        numFilePatterns: grid.blockRows.length,
        rowsPerPattern: MEDLEY_ROWS_PER_PATTERN,
        moduleSize: buffer.byteLength,
        encoder: medleyEncoder,
        filePatternAddrs: grid.filePatternAddrs,
        filePatternSizes: grid.filePatternSizes,
        trackMap: grid.trackMap,
        blockRows: grid.blockRows,
        propagateSharedCells: true,
        // One play of a timed stream item; a note typed inside it splits the item, so it shows at every play under the same
        // instrument (sharedCellEdits; `soundTranspose` carries it). The typed note is the same under every transpose.
        holds: grid.holds.map(h => ({
          pattern: Math.floor(h.tick / MEDLEY_ROWS_PER_PATTERN), channel: h.voice, row: h.tick % MEDLEY_ROWS_PER_PATTERN,
          span: h.dur - 1, at: h.offset, standalone: h.rest, transpose: 0, soundTranspose: h.instrument, instrument: h.instrument,
        })),
        noteBytes: grid.placements.map(pl => ({
          pattern: Math.floor(pl.tick / MEDLEY_ROWS_PER_PATTERN), channel: pl.voice,
          row: pl.tick % MEDLEY_ROWS_PER_PATTERN, offset: pl.offset, note: pl.note, transpose: pl.delta,
        })),
        playTranspose: (pattern: number, row: number, channel: number) => grid.bias[channel]?.[pattern * MEDLEY_ROWS_PER_PATTERN + row] ?? 0,
      } as UADEVariablePatternLayout,
    } : { gridUnmatchedReason: 'the module has no song table the Medley player can read' }),
  };
}
