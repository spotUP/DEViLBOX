/**
 * Grid edits to the running PreTracker replayer. A grid channel shows one single-channel track of the .prt's pool
 * (importMetadata.prtTrackMap); player_set_track_cell writes the track's 3 bytes in the module the replayer reads.
 */
import type { TrackerSong } from '../TrackerReplayer';
import type { LiveCellEdit } from '../replayer/liveCellEdits';
import { encodePreTrackerCell, preTrackerStoredCell } from '@/lib/export/PreTrackerExporter';
import { PreTrackerEngine } from './PreTrackerEngine';

export function applyPreTrackerGridEdits(song: TrackerSong, edits: readonly LiveCellEdit[]): void {
  if (!PreTrackerEngine.hasInstance()) return;
  const engine = PreTrackerEngine.getInstance();
  const file = song.preTrackerFileData ? new Uint8Array(song.preTrackerFileData) : undefined;
  for (const { pattern, row, channel, cell } of edits) {
    const track = song.patterns[pattern]?.importMetadata?.prtTrackMap?.[channel];
    if (!track) continue; // track 0 is the implicit empty track: the file has no bytes for it
    engine.setTrackCell(track, row, ...encodePreTrackerCell(cell, file && preTrackerStoredCell(file, track, row)));
  }
}
