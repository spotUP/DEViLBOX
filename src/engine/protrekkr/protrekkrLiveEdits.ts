/**
 * Grid edits for a ProTrekkr / NoiseTrekker song playing on the ProTrekkrEngine. Each edited cell is encoded
 * against the song file's raw bytes (the exporter's merge encode, so bytes the grid does not show stay) and the
 * 42 bytes go to the running replayer (ptk_set_cell). A later Play loads the exported module (editedModuleForPlay).
 */
import type { TrackerSong } from '../TrackerReplayer';
import type { LiveCellEdit } from '../replayer/liveCellEdits';

export async function applyProTrekkrLiveEdits(song: TrackerSong, edits: readonly LiveCellEdit[]): Promise<void> {
  if (!song.protrekkrFileData) return;
  const { ProTrekkrEngine } = await import('./ProTrekkrEngine');
  if (!ProTrekkrEngine.hasInstance()) return;
  const { openProTrekkrSong } = await import('./protrekkrGridWasm');
  const { protrekkrCellBytes } = await import('@/lib/export/ProTrekkrExporter');
  const m = await openProTrekkrSong(new Uint8Array(song.protrekkrFileData));
  const engine = ProTrekkrEngine.getInstance();
  for (const { pattern, row, channel, cell } of edits) {
    if (channel >= m._ptk_tracks() || row >= m._ptk_pattern_rows(pattern)) continue;
    const at = m._ptk_cell(pattern, row, channel);
    // A cell edited back to the file's bytes still goes out: the replayer may hold an earlier edit of it.
    engine.setCell(pattern, row, channel, protrekkrCellBytes(m, cell, pattern, row, channel) ?? m.HEAPU8.slice(at, at + 42));
  }
}
