/**
 * Song play time and song length for the tracker readout ("0:37 / 1:42").
 *
 * Elapsed time reads the replayer's display ring, the audio clock that moves
 * the playhead row: a grid song maps the heard row back to its song time on
 * the one order walk (songRowTimeline, the DJ deck's timeAtRow), so a seek or
 * a Bxx jump shows the time of the row heard. A song with no walked rows (a
 * player with a placeholder grid) counts audio time since its first heard row.
 */
import type { SongRowTimeline } from '@/engine/dj/songRowTimeline';
import { timeAtRow } from '@/engine/dj/songRowTimeline';
import type { DisplayState } from '@/engine/PlaybackCoordinator';
import { formatDurationMs } from '@/lib/song/songAutoInfo';

/** Song length, ms: the grid walk's end when the grid holds notes (the length the grid-vs-UADE tests check), else the SongDB entry; undefined when neither is known. */
export function songLengthMs(timeline: SongRowTimeline | null, songDBMs?: number): number | undefined {
  if (timeline && timeline.timesMs.length > 0 && timeline.endMs > 0) return timeline.endMs;
  return songDBMs && songDBMs > 0 ? songDBMs : undefined;
}

/**
 * Play time, ms, at `audioTime` for the heard display state. `startTime`: the
 * audio time of the first row heard this play, for songs with no walked rows.
 */
export function songElapsedMs(
  timeline: SongRowTimeline | null,
  state: Pick<DisplayState, 'row' | 'position' | 'time' | 'duration'> | null,
  audioTime: number,
  startTime: number | null,
): number {
  if (!state) return 0;
  if (timeline && timeline.timesMs.length > 0) {
    const into = state.duration > 0 ? (audioTime - state.time) / state.duration : 0;
    const ms = timeAtRow(timeline, state.position, state.row, into);
    if (ms !== null) return ms;
  }
  return startTime === null ? 0 : Math.max(0, audioTime - startTime) * 1000;
}

/** "0:37 / 1:42", or "0:37" when the length is not known. */
export function songTimeLabel(elapsedMs: number, totalMs: number | undefined): string {
  const elapsed = formatDurationMs(elapsedMs);
  return totalMs === undefined ? elapsed : `${elapsed} / ${formatDurationMs(totalMs)}`;
}
