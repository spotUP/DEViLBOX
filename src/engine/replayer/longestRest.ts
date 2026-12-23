/**
 * The longest stretch of a song's grid without a new note, in seconds, over the loop too. The silence detector must
 * outwait it: bostonbombclub.mok rests 9.5 s before it loops, and 5 s of silence read as its end (2026-12-23).
 */
import { isPitchedNote } from '@/lib/tracker/noteValue';
import { songTickGrid, type TickGridSong } from './tickGridFollow';

/** The length most rows have, of the rows that start a note. */
function usualLength(rows: ReadonlyArray<{ ticks: number; hit: boolean }>): number {
  const counts = new Map<number, number>();
  for (const { ticks, hit } of rows) if (hit && ticks > 0) counts.set(ticks, (counts.get(ticks) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 0;
}

/**
 * 0 for a song without notes in its grid.
 * shortcut: runs on the start tempo and the grid as it is when play starts, upgrade when a song with a slower Fxx tempo is cut off in a rest.
 */
export function longestRestSeconds(song: TickGridSong): number {
  const grid = songTickGrid(song);
  const played = grid.played;
  const hitAt = (pos: number, row: number): boolean =>
    !!song.patterns[song.songPositions[pos] ?? -1]?.channels.some((ch) => isPitchedNote(ch.rows[row]?.note));
  const rows = played
    ? played.tick.map((t, i) => ({ ticks: (played.tick[i + 1] ?? played.endTick) - t, hit: hitAt(played.songPos[i]!, played.row[i]!) }))
    : song.songPositions.flatMap((p, pos) =>
      Array.from({ length: song.patterns[p]?.length ?? 0 }, (_, row) => ({ ticks: grid.speed, hit: hitAt(pos, row) })));

  const starts: number[] = [];
  const loopRow = played ? Math.max(0, played.loopIndex)
    : song.songPositions.slice(0, grid.loopFrom ?? 0).reduce((n, p) => n + (song.patterns[p]?.length ?? 0), 0);
  let end = 0;
  let loopTick = 0;
  rows.forEach(({ ticks, hit }, i) => {
    if (i === loopRow) loopTick = end;
    if (hit) starts.push(end);
    end += ticks;
  });
  if (starts.length === 0) return 0;
  // Over the loop: from the last note to the end, then from the loop start on to its first note.
  let longest = end - starts[starts.length - 1]! + (starts.find((t) => t >= loopTick) ?? loopTick) - loopTick;
  for (let i = 1; i < starts.length; i++) longest = Math.max(longest, starts[i]! - starts[i - 1]!);

  // Rows counted in a player's own finer tick (Silmarils, 216 Hz) never last `speed` ticks: there the speed stands for the usual row.
  const ticksPerSpeed = rows.some((r) => r.ticks === grid.speed) ? grid.speed : usualLength(rows) || grid.speed;
  const rowSeconds = (song.initialSpeed || 6) * 2.5 / (song.initialBPM || 125);
  return longest / ticksPerSpeed * rowSeconds;
}
