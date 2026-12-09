/**
 * Sub-row progress for a play head that only reports whole rows (a WASM engine's
 * position). The row length is measured from the row changes themselves, so it
 * holds for any engine, tempo or tempo multiplier, with no format knowledge.
 */
export interface RowProgressClock {
  /** Feed the row seen this frame; returns sub-row progress 0..1 at `now` (ms). */
  update(row: number, now: number): number;
  /** Pin the clock to a known position (a scratch's play head), so the handover keeps its sub-row place. */
  hold(row: number, progress: number, now: number): void;
}

export function createRowProgressClock(): RowProgressClock {
  let lastRow = -1;
  let rowStart = 0;
  let rowMs = 0;
  return {
    update(row, now) {
      if (row !== lastRow) {
        const dt = now - rowStart;
        // Only a plain one-row step measures the row length; a jump, wrap or stall would skew it.
        if (lastRow >= 0 && row === lastRow + 1 && dt > 5 && dt < 2000) {
          rowMs = rowMs > 0 ? rowMs * 0.8 + dt * 0.2 : dt;
        }
        lastRow = row;
        rowStart = now;
      }
      return rowMs > 0 ? Math.min(Math.max((now - rowStart) / rowMs, 0), 1) : 0;
    },
    hold(row, progress, now) {
      lastRow = row;
      rowStart = rowMs > 0 ? now - progress * rowMs : now;
    },
  };
}
