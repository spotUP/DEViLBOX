/** Rows counted from the start of the song: the time axis of a song lane. */

interface SizedPattern { length: number }

/** Song row where each position starts, plus the length of the song as the last entry. */
export function songPositionStarts(order: readonly number[], patterns: readonly SizedPattern[]): number[] {
  const starts = [0];
  order.forEach((index, i) => starts.push(starts[i] + (patterns[index]?.length ?? 0)));
  return starts;
}

/**
 * Song row of a playing place. A pattern loop plays a one-entry order: `loopPosition` (the place of that pattern in
 * the whole song) then stands for the position, so the song lane keeps the value it has there.
 */
export function playingSongRow(
  playing: { order: readonly number[]; position: number; row: number },
  song: { order: readonly number[]; loopPosition: number; patterns: readonly SizedPattern[] },
): number {
  const looped = playing.order.length === 1 && song.order.length > 1
    && song.order[song.loopPosition] === playing.order[0];
  const order = looped ? song.order : playing.order;
  const position = looped ? song.loopPosition : playing.position;
  return (songPositionStarts(order, song.patterns)[position] ?? 0) + playing.row;
}
