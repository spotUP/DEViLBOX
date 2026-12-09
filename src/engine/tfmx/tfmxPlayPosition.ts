/**
 * Where the TFMX grid is while the native decoder plays.
 *
 * The decoder (TFMXDecoder::getPlayPosition) reports the trackstep it plays, the mdat file
 * offset of the pattern command its first playing voice is on, and the ticks that voice
 * still waits on it. The grid has one pattern per shown trackstep (TFMXNativeData.gridSteps)
 * and its rows are pattern ticks (TFMXNativeData.gridRowTicks); a command sits on the row of
 * the tick it plays, with its file offset (UADEPatternLayout.getCellFileOffset). The row is
 * the command's tick plus the ticks of its wait already played; no time is guessed.
 */
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';

export interface TFMXGridPosition {
  /** Grid pattern index (= song position: the TFMX grid order is 0..n-1). */
  pattern: number;
  row: number;
}

/**
 * The grid pattern and row the decoder is at, or null when the step has no grid
 * pattern or the offset is no command of it (the grid then stays where it was).
 */
export function tfmxGridPositionAt(
  layout: Pick<UADEPatternLayout, 'getCellFileOffset' | 'numChannels'>,
  gridSteps: readonly number[],
  gridRowTicks: readonly (readonly number[])[],
  /** Rows of a grid pattern (the tracker pattern's length). */
  rowCount: (pattern: number) => number,
  step: number,
  offset: number,
  /** Ticks the voice still waits on the command (decoder tr.pattern.wait); -1 when unknown. */
  wait: number,
): TFMXGridPosition | null {
  const pattern = gridSteps.indexOf(step);
  if (pattern < 0 || !layout.getCellFileOffset) return null;
  const ticks = gridRowTicks[pattern];
  const rows = rowCount(pattern);
  for (let ch = 0; ch < layout.numChannels; ch++) {
    for (let row = 0; row < rows; row++) {
      if (layout.getCellFileOffset(pattern, row, ch) !== offset) continue;
      if (!ticks || wait < 0) return { pattern, row };
      // The command's ticks run to the tick of the voice's next command.
      const tick = ticks[row];
      let next = row + 1;
      while (next < rows && (layout.getCellFileOffset(pattern, next, ch) ?? -1) < 0) next++;
      const duration = next < rows ? ticks[next] - tick : 0;
      if (duration <= 0) return { pattern, row };
      // wait counts down from duration - 1 to 0 over the command's ticks.
      const target = tick + Math.min(duration - 1, Math.max(0, duration - 1 - wait));
      const at = ticks.indexOf(target, row);
      return { pattern, row: at < 0 ? row : at };
    }
  }
  return null;
}

/**
 * The row each column plays at decoder tick `tick` of a step: the last run at or before that tick
 * (TFMXNativeData.gridChannelRuns). Every column gets its own row, never -1 (the shared playhead is
 * voice 0's and would drag other columns with it): a column with no run in the step (its track is idle,
 * or a four-voice module's columns 4-7) rests on row 0; before its first run a column runs from row 0 on
 * the step clock, so it reaches its first command's row (rows are pattern ticks) without a jump.
 * `tick` may be fractional; with the step's row ticks (TFMXNativeData.gridRowTicks) the row is
 * fractional too: the column moves on from its command's row at pattern-tick speed, so it scrolls
 * smoothly between commands instead of jumping to the next command's row.
 */
export function tfmxChannelRowsAt(runs: readonly (readonly number[])[], tick: number, rowTicks?: readonly number[]): number[] {
  return runs.map((r) => {
    if (r.length === 0) return 0;
    let row = 0, runTick = 0;
    for (let i = 0; i + 1 < r.length && r[i] <= tick; i += 2) { runTick = r[i]; row = r[i + 1]; }
    if (!rowTicks || rowTicks[row] === undefined) return row;
    // Pattern tick the column is on: its command's tick plus the decoder ticks since it read it.
    const local = rowTicks[row] + (tick - runTick);
    let at = row;
    while (at + 1 < rowTicks.length && rowTicks[at + 1] <= local) at++;
    const span = at + 1 < rowTicks.length ? rowTicks[at + 1] - rowTicks[at] : 0;
    return span > 0 ? at + Math.min(1, (local - rowTicks[at]) / span) : at;
  });
}
