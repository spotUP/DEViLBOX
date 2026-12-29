/**
 * Sub-row progress for a play head that only reports whole rows (a WASM engine's
 * position). The row length is measured from the row changes themselves, so it
 * holds for any engine, tempo or tempo multiplier, with no format knowledge.
 */
export interface RowProgressClock {
  /** Feed the row seen this frame; returns sub-row progress at `now` (ms): 0..1, below 0 when the row was reported early and above 1 while the next report is late (see rowAhead). */
  update(row: number, now: number): number;
  /** Pin the clock to a known position (a scratch's play head), so the handover keeps its sub-row place. */
  hold(row: number, progress: number, now: number): void;
}

/** How far outside the reported row the clock may be: its report came early, or the next one is late (rows). */
const LEAD = 0.5;

export function createRowProgressClock(): RowProgressClock {
  let lastRow = -1;
  let rowStart = 0;
  let seenAt = 0;
  let rowMs = 0;
  return {
    update(row, now) {
      if (row !== lastRow) {
        // Rows passed since the last frame; a wrap or a jump counts as one.
        const rows = row > lastRow && row - lastRow <= 8 ? row - lastRow : 1;
        const dt = (now - seenAt) / rows;
        const late = now - (rowStart + rows * rowMs);
        if (lastRow >= 0 && rowMs > 0 && Math.abs(late) < rowMs / 2) {
          // On time. A frame sees the new row up to a frame after it began (60 frames a second, a 108 ms row: 0 and
          // 8 ms late in turn), so the row does not restart at `now`, which made every row one frame short or long.
          // It starts where the clock says, pulled gently toward the sighting; far off (a tempo change), it hurries.
          const far = Math.abs(late) > rowMs / 5;
          rowMs += far ? (dt - rowMs) * 0.5 : (dt - rowMs) * 0.1 + late * 0.01;
          rowStart = now - late * (far ? 0.5 : 0.95);
        } else {
          // Only a plain one-row step measures the row length; a jump, wrap or stall would skew it.
          if (lastRow >= 0 && row === lastRow + 1 && dt > 5 && dt < 2000) {
            rowMs = rowMs > 0 ? rowMs * 0.8 + dt * 0.2 : dt;
          }
          rowStart = now;
        }
        lastRow = row;
        seenAt = now;
      }
      return rowMs > 0 ? Math.min(Math.max((now - rowStart) / rowMs, -LEAD), 1 + LEAD) : 0;
    },
    hold(row, progress, now) {
      lastRow = row;
      rowStart = rowMs > 0 ? now - progress * rowMs : now;
      seenAt = rowStart;
    },
  };
}

/**
 * The row and sub-row progress to draw for a clock outside the reported `row`: the next row when its report is late,
 * the previous one when this report came early. Held at the first row and at the end of the last of the pattern's `rows`.
 */
export function rowAhead(row: number, progress: number, rows: number): { row: number; progress: number } {
  if (progress < 0) return row > 0 ? { row: row - 1, progress: progress + 1 } : { row, progress: 0 };
  return progress >= 1 && row + 1 < rows ? { row: row + 1, progress: progress - 1 } : { row, progress: Math.min(progress, 1) };
}

/**
 * Per-frame rows for play heads that report fractional per-column rows a few times a frame
 * apart (TFMX columns, about every 21 ms): each column runs on at the speed its last two
 * reports showed, for at most `maxMs` after a report, so it moves every frame instead of
 * in report-sized steps. A column that jumps back (loop, new step) or stops is taken as is.
 */
export function createChannelRowsClock(maxMs = 50): (rows: readonly number[], now: number) => number[] {
  let last: readonly number[] = [];
  let lastAt = 0;
  let speed: number[] = [];
  return (rows, now) => {
    if (rows !== last) {
      const dt = now - lastAt;
      speed = rows.map((r, ch) => {
        const d = r - (last[ch] ?? -1);
        return last[ch] !== undefined && last[ch] >= 0 && r >= 0 && d >= 0 && d < 2 && dt > 0 && dt < 200 ? d / dt : 0;
      });
      last = rows;
      lastAt = now;
    }
    const ahead = Math.min(now - lastAt, maxMs);
    return rows.map((r, ch) => (r >= 0 ? r + (speed[ch] ?? 0) * ahead : r));
  };
}

/**
 * The shared play row for a view whose columns report fractional rows on one clock (TFMX):
 * the furthest column, since a live column cannot pass the song's tick and an ended or
 * looped one only falls behind. Whole row plus sub-row progress; null when no column plays.
 */
export function sharedRowOfChannels(rows: readonly number[]): { row: number; progress: number } | null {
  const top = Math.max(-1, ...rows);
  return top < 0 ? null : { row: Math.floor(top), progress: top - Math.floor(top) };
}

/**
 * The fractional row of `tick` in a column that has its own rows: `ticks[row]` is the tick each row starts at
 * (ascending) and `end` the tick the last row ends at. A row lasts until the next row's tick, so the column
 * moves through a short row faster than through a long one and columns of one pattern can differ in row
 * count (TFMX, where every channel plays its own pattern at its own step). Rows of no length are passed at
 * once. 0 before the first row; the row count at or after `end`.
 */
export function rowAtChannelTick(ticks: readonly number[], end: number, tick: number): number {
  const n = ticks.length;
  if (n === 0 || tick <= ticks[0]) return 0;
  if (tick >= end) return n;
  let at = 0;
  while (at + 1 < n && ticks[at + 1] <= tick) at++;
  const span = (at + 1 < n ? ticks[at + 1] : end) - ticks[at];
  return span > 0 ? at + Math.min(1, (tick - ticks[at]) / span) : at;
}
