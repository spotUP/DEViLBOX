/**
 * Grid edits for an 8 Voices song: each cell is encoded to its 4 stored bytes in C++
 * (voices8_encode_cell) and written into the song file at its C++ offset (voices8_cell_offset),
 * so save and export carry it (Voices8Exporter); the running engine gets the same bytes poked
 * into its pattern block, heard when that row next plays.
 */
import type { TrackerSong } from '../TrackerReplayer';
import type { LiveCellEdit } from '../replayer/liveCellEdits';
import { voices8CellOffset, voices8EditModule, voices8EncodeCell } from './voices8Wasm';

export async function applyVoices8ModuleEdits(song: TrackerSong, edits: readonly LiveCellEdit[]): Promise<void> {
  if (!song.voices8FileData) return;
  const m = await voices8EditModule();
  const file = new Uint8Array(song.voices8FileData.slice(0));
  const pokes: { offset: number; bytes: Uint8Array }[] = [];
  for (const e of edits) {
    // Pattern index = 8 Voices pattern number (Voices8Parser); a cell past a truncated file's end is not stored.
    const offset = voices8CellOffset(m, e.pattern, e.row, e.channel);
    if (offset < 0 || offset + 4 > file.length) continue;
    const bytes = voices8EncodeCell(m, e.cell);
    file.set(bytes, offset);
    pokes.push({ offset, bytes });
  }
  if (pokes.length === 0) return;
  const module = file.buffer as ArrayBuffer;
  song.voices8FileData = module;
  const { useFormatStore } = await import('@stores/useFormatStore');
  useFormatStore.setState({ voices8FileData: module });
  const { Voices8Engine } = await import('./Voices8Engine');
  if (!Voices8Engine.hasInstance()) return;
  const engine = Voices8Engine.getInstance();
  for (const p of pokes) engine.poke(p.offset, p.bytes);
}
