/**
 * Decide the song order the replayer is loaded with, and how Play Pattern's
 * loop is expressed.
 *
 * The song order is the SINGLE SOURCE OF TRUTH for position -> pattern. Every
 * engine-driven format (libopenmpt, Hively/AHX, UADE, AdPlug, Furnace) reports
 * its position as an index into the real order and the coordinator resolves the
 * displayed pattern through `context.songPositions[position]`.
 *
 * Play Pattern therefore must NOT truncate the order to the single looped
 * pattern. Doing so made every reported position beyond 0 unresolvable, so the
 * pattern editor and the pos/pattern counters sat on pattern 0 for the whole
 * song while a different pattern played — read by users as "notes are missing
 * from the pattern". Looping is a RANGE over the real order instead, applied
 * via TrackerReplayer.setPatternLoop().
 */
export interface EffectiveSongOrder {
  /** Pattern order handed to loadSong — always the song's real order. */
  songPositions: number[];
  /** Number of song positions to play. */
  songLength: number;
  /** Inclusive song-position range to loop, or null for full-song playback. */
  loopRange: { start: number; end: number } | null;
}

export function computeEffectiveSongOrder(
  isLooping: boolean,
  patternOrder: number[],
  positionIndex: number,
): EffectiveSongOrder {
  // An empty order would make every position unresolvable — fall back to a
  // single entry so position 0 always maps to a real pattern.
  const songPositions = patternOrder.length > 0 ? patternOrder : [0];
  // The order is the song: the import-time length (modData.songLength) goes
  // stale on any order edit - too long after a removal (the replayer stalls on
  // an unresolvable position), too short after an append (it never plays).
  const songLength = songPositions.length;

  if (!isLooping) {
    return { songPositions, songLength, loopRange: null };
  }

  const pos = Math.max(0, Math.min(positionIndex, songPositions.length - 1));
  return { songPositions, songLength, loopRange: { start: pos, end: pos } };
}

/**
 * Where the cursor goes after `count` positions are inserted (count > 0) or
 * removed (count < 0) at `at`: it stays on the entry it was on. A cursor at
 * `at` stays put, so it lands on an inserted entry or on what moved into a
 * removed one (remove + insert at the cursor replaces that slot in place).
 * The caller clamps to the new order length.
 */
export function shiftPositionIndex(pos: number, at: number, count: number): number {
  return pos > at ? Math.max(at, pos + count) : pos;
}

/**
 * Slot-mute keys (`position:channel`) after the same edit: keys follow their
 * position, keys of removed positions are dropped.
 */
export function shiftSlotMuteKeys(keys: Set<string>, at: number, count: number): Set<string> {
  const next = new Set<string>();
  for (const key of keys) {
    const [pos, ch] = key.split(':');
    const p = Number(pos);
    if (p < at) next.add(key);
    else if (count > 0 || p >= at - count) next.add(`${p + count}:${ch}`);
  }
  return next;
}

/**
 * Whether an engine-reported song position has left the Play Pattern loop and
 * must be seeked back.
 *
 * Engine-driven formats sequence themselves and do not honour the replayer's
 * loop range, so the range has to be enforced from outside by seeking the
 * engine. Only meaningful for engines that can actually be seeked — enforcing
 * it on one that cannot would pin the display at the loop start while the
 * audio carries on elsewhere, which is the bug this whole area just fixed.
 */
export function shouldSeekBackToLoop(
  position: number,
  loopActive: boolean,
  loopStart: number,
  loopEnd: number,
): boolean {
  if (!loopActive || loopStart < 0) return false;
  return position < loopStart || position > loopEnd;
}
