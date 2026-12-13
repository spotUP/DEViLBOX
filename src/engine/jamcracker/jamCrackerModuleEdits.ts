/**
 * Grid edits for a JamCracker song: each cell is encoded to its 8 module bytes (the parser's
 * uadePatternLayout), written into song.jamCrackerFileData (so save, export and the next load
 * carry it) and poked into the running JamCracker WASM (jc_set_pattern_cell, one byte per field).
 * The song plays in the JamCracker engine, not UADE, so a chip-RAM write would not be heard.
 */
import type { TrackerSong } from '../TrackerReplayer';
import type { LiveCellEdit } from '../replayer/liveCellEdits';
import { encodeStoredCell, getCellFileOffset } from '../uade/UADEPatternEncoder';

export async function applyJamCrackerModuleEdits(song: TrackerSong, edits: readonly LiveCellEdit[]): Promise<void> {
  const layout = song.uadePatternLayout;
  if (!layout || !song.jamCrackerFileData) return;
  // Same buffer the format store holds (applyEditorMode assigns the reference), so both see the edit.
  const bytes = new Uint8Array(song.jamCrackerFileData);
  const size = layout.bytesPerCell;
  const { JamCrackerEngine } = await import('./JamCrackerEngine');
  const engine = JamCrackerEngine.hasInstance() ? JamCrackerEngine.getInstance() : null;
  for (const e of edits) {
    const off = getCellFileOffset(layout, e.pattern, e.row, e.channel);
    if (off < 0 || off + size > bytes.length) continue;
    const raw = encodeStoredCell(layout, e.pattern, e.row, e.channel, e.cell, bytes.slice(off, off + size));
    if (!raw) continue;
    bytes.set(raw.subarray(0, size), off);
    if (engine) for (let i = 0; i < size; i++) engine.setPatternCell(e.pattern, e.row, e.channel, i, raw[i]);
  }
}
