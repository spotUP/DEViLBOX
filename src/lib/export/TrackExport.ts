/**
 * FastTracker 2 track files (.xt): one channel of a pattern.
 *
 * Layout from the FastTracker 2 source (ft2_pattern_ed.c, loadTrack and saveTrack): u16 version (1), u16 rows,
 * then one 5-byte cell a row. Files DEViLBOX wrote before 2026-12-26 were JSON under the same name; those still load.
 */
import type { Pattern, TrackerCell } from '@typedefs';
import { EMPTY_CELL } from '@typedefs';
import { downloadFT2File, FT2_CELL_SIZE, FT2_MAX_ROWS, newFT2File, oldJsonFile, readFT2Cell, readFT2Rows, writeFT2Cell } from './PatternExport';

const HEADER_SIZE = 4;

/** The channel as .xt bytes. */
export function writeXT(channelIndex: number, pattern: Pattern): Uint8Array<ArrayBuffer> {
  const channel = pattern.channels[channelIndex];
  if (!channel) throw new Error(`Channel ${channelIndex + 1} is not in the pattern.`);
  const rows = Math.min(pattern.length, FT2_MAX_ROWS);
  const bytes = newFT2File(rows, rows);
  for (let row = 0; row < rows; row++) writeFT2Cell(channel.rows[row], bytes, HEADER_SIZE + row * FT2_CELL_SIZE);
  return bytes;
}

/** The cells of an .xt file. */
export function readXT(buffer: ArrayBuffer): TrackerCell[] {
  const bytes = new Uint8Array(buffer);
  const old = oldJsonFile(bytes);
  if (old) return (old.data as TrackerCell[]).slice(0, old.rows);
  return Array.from({ length: readFT2Rows(bytes, 1, 'track') }, (_, row) => readFT2Cell(bytes, HEADER_SIZE + row * FT2_CELL_SIZE, 0));
}

/** Put .xt cells into a channel. The pattern keeps its length, as in FastTracker 2: extra rows are dropped, later ones stay. */
export function placeXT(pattern: Pattern, channelIndex: number, cells: TrackerCell[]): void {
  const channel = pattern.channels[channelIndex];
  if (!channel) return;
  channel.rows = channel.rows.map((cell, row) => (cells[row] ? { ...EMPTY_CELL, ...cells[row] } : cell));
}

/** Download the channel as an .xt file. */
export function downloadTrack(channelIndex: number, pattern: Pattern): void {
  downloadFT2File(writeXT(channelIndex, pattern), `${pattern.channels[channelIndex]?.name ?? 'Track'}.xt`);
}
