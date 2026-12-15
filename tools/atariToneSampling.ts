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
