/**
 * SynTrackerParser.ts — SynTracker (Twice/RAVE, 1993)
 *
 * Layout as the player reads it (third-party/nuade/players/syntracker/syntracker.c, from the
 * Wanted Team "Syntracker V1.70 Replayer-StkModule"), big-endian:
 *   0x0000  "SYNTRACKER-SONG:" magic (16 bytes)
 *   0x0010  u16 song length (positions played; the song loops to position 0)
 *   0x0012  u16 pattern count - 1
 *   0x0014  32 instrument names, 32 bytes each
 *   0x0414  32 instrument records, 16 bytes each
 *   0x0614  per voice 128 pattern numbers (voice * 128 + position)
 *   0x0814  per voice 128 transposes (signed, added to the note at play time)
 *   0x0A14  patterns: 32 rows x 4 bytes (note, instrument, command letter, parameter)
 *
 * Note byte n (1..72) plays period k_periods[n + transpose - 1]; the grid cell holds the typed
 * note (the period of n), the position's transpose goes in the layout's playTranspose.
 * The instrument byte and parameter are kept as the file has them; the command letter sits in its own
 * effTyp block (synTrackerEffectGlyphs.ts).
 *
 * UADE eagleplayer.conf: SynTracker  prefixes=st,synmod
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { STK_FX_BASE } from './synTrackerEffectGlyphs';

const SYNTRACKER_MAGIC = 'SYNTRACKER-SONG:';
const PATTERN_BASE = 0x0A14;
const ROWS_PER_PATTERN = 32;
const BYTES_PER_CELL = 4;
const BYTES_PER_PATTERN = ROWS_PER_PATTERN * BYTES_PER_CELL; // 128
const POSITION_LIST_BASE = 0x0614;
const POSITION_LIST_SIZE = 128; // bytes per channel
const TRANSPOSE_BASE = 0x0814;
const NAME_BASE = 0x0014;
const NAME_SIZE = 32;
const NUM_INSTRUMENTS = 32;
const NUM_CHANNELS = 4;

/** The player's period table (syntracker.c k_periods): note byte n plays K_PERIODS[n - 1]. */
const K_PERIODS = [
  6832, 6464, 6096, 5744, 5424, 5120, 4832, 4560, 4304, 4064, 3840, 3616, 3416, 3232, 3048, 2872, 2712, 2560,
  2416, 2280, 2152, 2032, 1920, 1808, 1708, 1616, 1524, 1436, 1356, 1280, 1208, 1140, 1076, 1016, 960, 904,
  854, 808, 762, 718, 678, 640, 604, 570, 538, 508, 480, 452, 427, 404, 381, 359, 339, 320,
  302, 285, 269, 254, 240, 226, 214, 202, 190, 180, 169, 160, 151, 143, 134, 127, 120, 113,
];

/** Grid note of each note byte; 0 where the grid cannot name the period (bytes 11, 12 and above 72). */
const NOTE_OF_BYTE: number[] = Array.from({ length: 256 }, (_, b) => (b >= 1 && b <= K_PERIODS.length ? periodToGridNote(K_PERIODS[b - 1]) : 0));
const BYTE_OF_NOTE = new Map<number, number>();
NOTE_OF_BYTE.forEach((n, b) => { if (n !== 0 && !BYTE_OF_NOTE.has(n)) BYTE_OF_NOTE.set(n, b); });

/** The note byte a grid note writes (0 when the player has no such note). */
export function synTrackerNoteByte(note: number): number { return BYTE_OF_NOTE.get(note) ?? 0; }

function readString(data: Uint8Array, offset: number, maxLen: number): string {
  let end = offset;
  const limit = Math.min(offset + maxLen, data.length);
  while (end < limit && data[end] !== 0) end++;
  const bytes = data.slice(offset, end);
  return String.fromCharCode(...bytes).replace(/[\x00-\x1f]/g, '').trim();
}

/** The 4 file bytes of a grid cell: note byte, instrument byte, command letter (ASCII), parameter. */
export function encodeSynTrackerCell(cell: TrackerCell): Uint8Array {
  const typ = cell.effTyp ?? 0;
  // The effect column types letters as 10..35 (A..Z): the module stores them in ASCII.
  const command = typ >= 10 && typ <= 35 ? typ + 0x37 : typ & 0xff;
  return Uint8Array.of(synTrackerNoteByte(cell.note ?? 0), (cell.instrument ?? 0) & 0xff, command, (cell.eff ?? 0) & 0xff);
}

export function decodeSynTrackerCell(raw: Uint8Array): TrackerCell {
  return { note: NOTE_OF_BYTE[raw[0]], instrument: raw[1], volume: 0, effTyp: raw[2] ? STK_FX_BASE + raw[2] : 0, eff: raw[3], effTyp2: 0, eff2: 0 } as TrackerCell;
}

export function isSynTrackerFormat(buffer: ArrayBuffer | Uint8Array, filename?: string): boolean {
  // Check magic first
  const data = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (data.length >= 16) {
    const magic = String.fromCharCode(...data.slice(0, 16));
    if (magic === SYNTRACKER_MAGIC) return true;
  }
  // Fallback to filename prefix
  if (filename) {
    const base = (filename.split('/').pop() ?? '').toLowerCase();
    if (base.startsWith('synmod.') || base.startsWith('st.')) return true;
  }
  return false;
}

export function parseSynTrackerFile(buffer: ArrayBuffer, filename: string): TrackerSong {
  const data = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName.replace(/^(st|synmod)\./i, '') || baseName;

  if (data.length < PATTERN_BASE + BYTES_PER_PATTERN) {
    // Too small for valid SynTracker file — return minimal song
    return buildMinimalSong(moduleName, filename, buffer);
  }

  // Header (syntracker.c stk_module_parse)
  const songLength = Math.max(1, Math.min(view.getUint16(0x10), POSITION_LIST_SIZE));
  const instrumentNames: string[] = [];
  for (let i = 0; i < NUM_INSTRUMENTS; i++) instrumentNames.push(readString(data, NAME_BASE + i * NAME_SIZE, NAME_SIZE));

  // Per-voice pattern numbers and transposes, one per position
  const positionLists: number[][] = [];
  const transposes: number[][] = [];
  for (let ch = 0; ch < NUM_CHANNELS; ch++) {
    const off = POSITION_LIST_BASE + ch * POSITION_LIST_SIZE;
    positionLists.push(Array.from(data.slice(off, off + POSITION_LIST_SIZE)));
    const toff = TRANSPOSE_BASE + ch * POSITION_LIST_SIZE;
    transposes.push(Array.from(data.slice(toff, toff + POSITION_LIST_SIZE), (t) => (t << 24) >> 24));
  }

  // Build combined multi-channel patterns from per-channel pattern data.
  // Each song position combines one per-channel pattern from each of the 4 channels.
  const patterns: TrackerSong['patterns'] = [];
  for (let pos = 0; pos < songLength; pos++) {
    const channels = [];
    for (let ch = 0; ch < NUM_CHANNELS; ch++) {
      const patIdx = positionLists[ch][pos];
      const patOff = PATTERN_BASE + patIdx * BYTES_PER_PATTERN;
      const rows = [];

      for (let row = 0; row < ROWS_PER_PATTERN; row++) {
        const cellOff = patOff + row * BYTES_PER_CELL;

        // Bounds check — if pattern data extends past file, emit empty row
        if (cellOff + BYTES_PER_CELL > data.length) {
          rows.push({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
          continue;
        }

        rows.push(decodeSynTrackerCell(data.subarray(cellOff, cellOff + BYTES_PER_CELL)));
      }

      channels.push({
        id: `channel-${ch}`,
        name: `Channel ${ch + 1}`,
        muted: false, solo: false, collapsed: false,
        volume: 100,
        pan: ch === 0 || ch === 3 ? -50 : 50,
        instrumentId: null, color: null,
        rows,
      });
    }

    patterns.push({
      id: `pattern-${pos}`,
      name: `Position ${pos}`,
      length: ROWS_PER_PATTERN,
      channels,
    });
  }

  // A played note byte the grid cannot name (bytes 11, 12, above 72) would show as an empty cell where a note plays.
  const unnamed = patterns.some((p) => p.channels.some((c) => c.rows.some((r, row) => {
    const off = PATTERN_BASE + positionLists[Number(c.id.slice(8))][patterns.indexOf(p)] * BYTES_PER_PATTERN + row * BYTES_PER_CELL;
    return off < data.length && data[off] !== 0 && r.note === 0 && !(data[off + 1] >= 0x40 && data[off + 1] <= 0x4f);
  })));

  // Instruments: the 32 names the file holds (audio comes from the replayer)
  const instruments: InstrumentConfig[] = instrumentNames.map((name, i) => ({
    id: i + 1,
    name,
    type: 'synth' as const,
    synthType: 'Synth' as const,
    effects: [], volume: 0, pan: 0,
  } as InstrumentConfig));

  return {
    name: `${moduleName} [SynTracker]`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions: Array.from({ length: songLength }, (_, i) => i),
    songLength,
    restartPosition: 0,
    numChannels: NUM_CHANNELS,
    initialSpeed: 6,
    initialBPM: 125,
    linearPeriods: false,
    ...(unnamed ? { gridUnmatchedReason: 'This song plays notes below the lowest note the grid can name, so its grid is not shown.' } : {}),
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    uadePatternLayout: {
      formatId: 'synTracker',
      patternDataFileOffset: PATTERN_BASE,
      bytesPerCell: BYTES_PER_CELL,
      rowsPerPattern: ROWS_PER_PATTERN,
      numChannels: NUM_CHANNELS,
      numPatterns: songLength,
      moduleSize: buffer.byteLength,
      encodeCell: encodeSynTrackerCell,
      decodeCell: decodeSynTrackerCell,
      // Song position `pattern` plays, on channel `channel`, the pattern block its position list names.
      getCellFileOffset: (pattern: number, row: number, channel: number): number => {
        const patIdx = positionLists[channel]?.[pattern];
        if (patIdx === undefined || row < 0 || row >= ROWS_PER_PATTERN) return -1;
        const off = PATTERN_BASE + patIdx * BYTES_PER_PATTERN + row * BYTES_PER_CELL;
        return off + BYTES_PER_CELL <= buffer.byteLength ? off : -1;
      },
      // A channel's pattern block plays at every position naming it: a typed cell shows at all of them.
      propagateSharedCells: true,
      // The position's voice transpose is added to the note byte at play time (syntracker.c play_row).
      playTranspose: (pattern: number, _row: number, channel: number): number => transposes[channel]?.[pattern] ?? 0,
    } as UADEPatternLayout,
  };
}

function buildMinimalSong(name: string, filename: string, buffer: ArrayBuffer): TrackerSong {
  return {
    name: `${name} [SynTracker]`,
    format: 'MOD' as TrackerFormat,
    patterns: [{
      id: 'pattern-0', name: 'Pattern 0', length: ROWS_PER_PATTERN,
      channels: Array.from({ length: NUM_CHANNELS }, (_, ch) => ({
        id: `channel-${ch}`, name: `Channel ${ch + 1}`,
        muted: false, solo: false, collapsed: false,
        volume: 100, pan: ch === 0 || ch === 3 ? -50 : 50,
        instrumentId: null, color: null,
        rows: Array.from({ length: ROWS_PER_PATTERN }, () => (
          { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }
        )),
      })),
    }],
    instruments: [{ id: 1, name: '', type: 'synth' as const, synthType: 'Synth' as const, effects: [], volume: 0, pan: 0 } as InstrumentConfig],
    songPositions: [0], songLength: 1, restartPosition: 0,
    numChannels: NUM_CHANNELS, initialSpeed: 6, initialBPM: 125, linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer, uadeEditableFileName: filename,
  };
}
