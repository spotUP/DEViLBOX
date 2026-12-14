/**
 * Grid edits for a ProTrekkr / NoiseTrekker song playing on the ProTrekkrEngine. Each edited cell is encoded
 * against the song file's raw bytes (the exporter's merge encode, so bytes the grid does not show stay) and the
 * 42 bytes go to the running replayer (ptk_set_cell). A later Play loads the exported module (editedModuleForPlay).
 */
import type { TrackerSong } from '../TrackerReplayer';
import type { LiveCellEdit } from '../replayer/liveCellEdits';
import { useFormatStore } from '@/stores/useFormatStore';
import { useHistoryStore } from '@/stores/useHistoryStore';

export async function applyProTrekkrLiveEdits(song: TrackerSong, edits: readonly LiveCellEdit[]): Promise<void> {
  if (!song.protrekkrFileData) return;
  // Cells past the song's tracks are the 303 units' steps (protrekkr303Projection).
  edits = await (await import('./protrekkr303Projection')).applyPtk303GridEdits(edits);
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

/**
 * Switch a track on or off at one song position (the TRACK STATE table, ProTrekkr's Chan_Active_State). The table in
 * the format store is the edit's source of truth (the exporter writes it); the running replayer gets it at once.
 * The press is one undo step; undo and redo come back through setProTrekkrTrackState.
 */
export function toggleProTrekkrTrackState(position: number, track: number): void {
  const fmt = useFormatStore.getState();
  const row = fmt.positionTable?.voices[track]?.rows[position];
  if (!fmt.protrekkrFileData || !row) return;
  const before = row[0] === 'On';
  setProTrekkrTrackState(position, track, !before);
  useHistoryStore.getState().pushTrackStateAction(
    `Track ${track + 1} ${before ? 'Off' : 'On'} at position ${position}`, { position, track, before, after: !before });
}

/** Set one TRACK STATE cell in the format store and the running replayer (a press, an undo, a redo). */
export function setProTrekkrTrackState(position: number, track: number, on: boolean): void {
  useFormatStore.setState((s) => {
    const r = s.positionTable?.voices[track]?.rows[position];
    if (r) r[0] = on ? 'On' : 'Off';
  });
  void import('./ProTrekkrEngine').then(({ ProTrekkrEngine }) => {
    if (ProTrekkrEngine.hasInstance()) ProTrekkrEngine.getInstance().setActive(position, track, on);
  });
}

/** True when the song's TRACK STATE table differs from its file: Play then loads the exported song. */
export async function protrekkrTrackStateIsEdited(song: TrackerSong): Promise<boolean> {
  if (!song.protrekkrFileData || !song.positionTable) return false;
  const { openProTrekkrSong } = await import('./protrekkrGridWasm');
  const { protrekkrTrackStateEdits } = await import('@/lib/export/ProTrekkrExporter');
  return protrekkrTrackStateEdits(await openProTrekkrSong(new Uint8Array(song.protrekkrFileData)), song.positionTable).length > 0;
}
