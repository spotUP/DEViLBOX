// Tone sampling shared by both sides of tools/atari-st-prg-check.mts (Hatari trace and psgplay reference).

/** YM tone periods of channels A-C from the 16 registers. */
export const tonePeriods = (r: ArrayLike<number>): number[] => [0, 1, 2].map((c) => r[c * 2] | ((r[c * 2 + 1] & 15) << 8));

/**
 * One sample per `sub` fine samples: per channel, the period held most often in that window (ties: the lowest period).
 * An instant read aliases any tone effect faster than the sample rate: modmate/sitkoyin's timer arpeggio writes
 * 238,357,300,357 every 0.19 ms, and a 400 Hz instant read lands on a different value on each emulator.
 */
export function dominantPeriods(fine: number[][], sub: number): number[][] {
  const out: number[][] = [];
  for (let i = 0; i + sub <= fine.length; i += sub) {
    out.push([0, 1, 2].map((c) => {
      const count = new Map<number, number>();
      for (let k = i; k < i + sub; k++) count.set(fine[k][c], (count.get(fine[k][c]) ?? 0) + 1);
      let best = -1, bestN = 0;
      for (const [p, n] of count) if (n > bestN || (n === bestN && p < best)) { best = p; bestN = n; }
      return best;
    }));
  }
  return out;
}

/**
 * Share of a's first `changes` entries that b plays in the same order, or null when a is too short to judge.
 * Edit-distance alignment: one entry inserted or missing on either side (a single vibrato value) costs one entry, not
 * the rest of the list as a shift-only match did (cabbage/bull 0.46). Up to 3 leading and any trailing entries of b are
 * free (the two emulators start at different points).
 */
export function matchShare(a: number[], b: number[], changes: number): number | null {
  if (a.length < 4) return null;
  const n = Math.min(changes, a.length), m = b.length;
  let prev = Array.from({ length: m + 1 }, (_, j) => Math.max(0, j - 3));
  for (let i = 1; i <= n; i++) {
    const row = [i];
    for (let j = 1; j <= m; j++) row.push(Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    prev = row;
  }
  return Math.max(0, 1 - Math.min(...prev) / n);
}
