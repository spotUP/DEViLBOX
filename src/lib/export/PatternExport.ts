/**
 * FastTracker 2 pattern files (.xp): read and write.
 *
 * Layout from the FastTracker 2 source (third-party/fast tracker 2/src/ft2_pattern_ed.c, loadPattern and
 * savePattern): u16 version (1), u16 rows, then for every row 32 channels of 5 bytes (note, instrument,
 * volume column, effect, effect data), little endian. Files DEViLBOX wrote before 2026-12-26 were JSON under
 * the same name; those still load.
 */
import type { Pattern, TrackerCell } from '@typedefs';
import { EMPTY_CELL } from '@typedefs';
import { convertXMNote } from '@lib/import/ModuleConverter';
import { effectToVolumeColumnByte } from '@lib/tracker/volumeColumn';

export const FT2_CELL_SIZE = 5;
export const FT2_MAX_ROWS = 256;
const FT2_VERSION = 1;
const FT2_CHANNELS = 32;
const HEADER_SIZE = 4;
const NOTE_OFF = 97;
const MAX_INSTRUMENT = 128;
const MAX_EFFECT = 35;

/** The five bytes FastTracker 2 stores for a cell; notes and effects it has no byte for are left empty. */
export function writeFT2Cell(cell: TrackerCell | undefined, out: Uint8Array, at: number): void {
  if (!cell) return;
  if (cell.note >= 1 && cell.note <= NOTE_OFF) out[at] = cell.note;
  if (cell.instrument >= 1 && cell.instrument <= MAX_INSTRUMENT) out[at + 1] = cell.instrument;
  // The second effect column is the volume column's effect: XM holds one effect and the volume byte.
  out[at + 2] = cell.volume || effectToVolumeColumnByte(cell.effTyp2, cell.eff2);
  if (cell.effTyp <= MAX_EFFECT) {
    out[at + 3] = cell.effTyp;
    out[at + 4] = cell.eff;
  }
}

/** A stored cell, with the checks FastTracker 2 makes on load. `badInstrument`: what it puts for a number above 128. */
export function readFT2Cell(bytes: Uint8Array, at: number, badInstrument: number): TrackerCell {
  const effectFits = bytes[at + 3]! <= MAX_EFFECT;
  return convertXMNote({
    note: bytes[at]! > NOTE_OFF ? 0 : bytes[at]!,
    instrument: bytes[at + 1]! > MAX_INSTRUMENT ? badInstrument : bytes[at + 1]!,
    volume: bytes[at + 2]!,
    effectType: effectFits ? bytes[at + 3]! : 0,
    effectParam: effectFits ? bytes[at + 4]! : 0,
  });
}

/** A file header with room for `cells` cells. */
export function newFT2File(rows: number, cells: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(HEADER_SIZE + cells * FT2_CELL_SIZE);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, FT2_VERSION, true);
  view.setUint16(2, rows, true);
  return bytes;
}

/** The row count of a file with `channels` cells a row. Throws a message for the user when it is not such a file. */
export function readFT2Rows(bytes: Uint8Array, channels: number, kind: string): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < HEADER_SIZE || view.getUint16(0, true) !== FT2_VERSION) throw new Error(`This is not a FastTracker 2 ${kind} file.`);
  const rows = view.getUint16(2, true);
  if (rows === 0 || bytes.length < HEADER_SIZE + rows * channels * FT2_CELL_SIZE) throw new Error(`This ${kind} file is cut short.`);
  return Math.min(rows, FT2_MAX_ROWS);
}

/** The JSON of a file DEViLBOX wrote before it used the FastTracker 2 bytes, or null for a real one. */
export function oldJsonFile(bytes: Uint8Array): { rows: number; data: unknown } | null {
  if (bytes[0] !== 0x7b) return null; // '{'
  const file = JSON.parse(new TextDecoder().decode(bytes)) as { version?: number; rows?: number; data?: unknown };
  if (file.version !== 1 || !file.rows || !Array.isArray(file.data)) throw new Error('This pattern file is damaged.');
  return { rows: Math.min(file.rows, FT2_MAX_ROWS), data: file.data };
}

/** The pattern as .xp bytes. */
export function writeXP(pattern: Pattern): Uint8Array<ArrayBuffer> {
  const rows = Math.min(pattern.length, FT2_MAX_ROWS);
  const bytes = newFT2File(rows, rows * FT2_CHANNELS);
  for (let row = 0; row < rows; row++) {
    for (let ch = 0; ch < Math.min(pattern.channels.length, FT2_CHANNELS); ch++) {
      writeFT2Cell(pattern.channels[ch]!.rows[row], bytes, HEADER_SIZE + (row * FT2_CHANNELS + ch) * FT2_CELL_SIZE);
    }
  }
  return bytes;
}

/** The cells of an .xp file, [channel][row]. */
export function readXP(buffer: ArrayBuffer): TrackerCell[][] {
  const bytes = new Uint8Array(buffer);
  const old = oldJsonFile(bytes);
  if (old) return (old.data as TrackerCell[][]).map((rows) => rows.slice(0, old.rows));
  const rows = readFT2Rows(bytes, FT2_CHANNELS, 'pattern');
  return Array.from({ length: FT2_CHANNELS }, (_, ch) => Array.from({ length: rows }, (_, row) =>
    readFT2Cell(bytes, HEADER_SIZE + (row * FT2_CHANNELS + ch) * FT2_CELL_SIZE, MAX_INSTRUMENT)));
}

/**
 * Put .xp cells into a pattern, which takes the file's length as in FastTracker 2 (`keepLength`: a MOD pattern
 * is always 64 rows). Channels the file does not reach keep their notes.
 */
export function placeXP(pattern: Pattern, cells: TrackerCell[][], keepLength: boolean): void {
  const length = keepLength ? pattern.length : cells[0]?.length ?? pattern.length;
  pattern.channels.forEach((channel, ch) => {
    const source = cells[ch] ?? channel.rows;
    channel.rows = Array.from({ length }, (_, row) => ({ ...EMPTY_CELL, ...source[row] }));
  });
  pattern.length = length;
}

/** Download the pattern as an .xp file. */
export function downloadPattern(pattern: Pattern): void {
  downloadFT2File(writeXP(pattern), `${pattern.name}.xp`);
}

export function downloadFT2File(bytes: Uint8Array<ArrayBuffer>, filename: string): void {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
