/**
 * The playlist order the Auto DJ will play: the track on air, the one it has
 * lined up next, then the session plan's upcoming order (`autoDJSessionOrder`,
 * written by the session controller), then every other track in playlist order.
 * Each index appears once; out-of-range indices are dropped.
 *
 * shortcut: in shuffle mode the caller passes no upcoming order, because the
 * shuffle queue lives privately in DJAutoDJ; publish it to the store if the
 * list must show the full shuffle queue too.
 */
export function autoDJPlayOrder(
  trackCount: number,
  currentIndex: number,
  nextIndex: number,
  upcoming: readonly number[],
): number[] {
  const seen = new Set<number>();
  const order: number[] = [];
  const take = (i: number) => {
    if (Number.isInteger(i) && i >= 0 && i < trackCount && !seen.has(i)) {
      seen.add(i);
      order.push(i);
    }
  };
  take(currentIndex);
  take(nextIndex);
  upcoming.forEach(take);
  for (let i = 0; i < trackCount; i++) take(i);
  return order;
}
