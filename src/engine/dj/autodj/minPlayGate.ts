/**
 * Minimum Play Time gate for tracker decks (owner decision 2026-11-30, AUTODJ-SHORT-LOOP).
 *
 * Tracker decks carry no track length, so the Auto DJ sees Infinity time remaining.
 * A short looping song keeps looping until `minPlaySec` of play; the transition then
 * snaps to the next song-end (loop) event. An engine that gave no loop event during
 * the minimum transitions at once.
 *
 * Returns the time remaining the Auto DJ poll loop should use: Infinity = hold, 0 = go now.
 */
export function minPlayTimeRemaining(
  playedSec: number,
  minPlaySec: number,
  lastSongEndSec: number | null,
): number {
  if (minPlaySec <= 0) return Infinity; // Off: length unknown, as before
  if (playedSec < minPlaySec) return Infinity; // keep looping
  // shortcut: a song longer than the minimum whose first loop end has not come yet also goes now;
  // upgrade to a per-engine loop capability flag if long songs get cut at the minimum.
  if (lastSongEndSec === null) return 0; // engine gave no loop event: go now
  return lastSongEndSec >= minPlaySec ? 0 : Infinity; // wait for the next loop end
}
