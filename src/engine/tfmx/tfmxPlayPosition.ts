/**
 * Where the TFMX grid is while the native decoder plays.
 *
 * The decoder (TFMXDecoder::getPlayPosition) reports the trackstep it plays, the mdat file
 * offset of the pattern command its first playing voice is on, and the ticks that voice
 * still waits on it. The grid has one pattern per shown trackstep (TFMXNativeData.gridSteps)
 * and its rows are pattern ticks, TFMXNativeData.gridTicksPerRow apart (TFMXNativeData.gridRowTicks); a command sits on
 * the row of the tick it plays, with its file offset (UADEPatternLayout.getCellFileOffset for a row's
 * first command, TFMXNativeData.gridStackOffsets for the commands stacked after it). The row is
 * the command's tick plus the ticks of its wait already played; no time is guessed.
 */
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import type { TFMXNativeData } from '@/types/tfmxNative';
import { rowAtChannelTick } from '@/engine/rowProgressClock';

export interface TFMXGridPosition {
  /** Grid pattern index (= song position: the TFMX grid order is 0..n-1). */
  pattern: number;
  row: number;
}

/**
 * The grid pattern and row the decoder is at, or null when the step has no grid
 * pattern or the offset is no command of it (the grid then stays where it was).
 */
/** Pattern ticks after its row's own tick that the command at `offset` of `column` plays at (TFMXNativeData.gridDelays[gridPattern]: flat [fileOffset, delay, column, ...]); 0 for a command on the row's tick. */
export function tfmxCommandDelay(
  delays: readonly number[] | undefined,
  offset: number,
  column: number,
  /** TFMXNativeData.gridDelayRows of the pattern and the cell's row: a command a loop plays again sits in several rows, each pass with its own delay. Without them the first entry counts. */
  delayRows?: readonly number[],
  row?: number,
): number {
  for (let i = 0; delays && i + 2 < delays.length; i += 3) {
    if (delays[i] === offset && delays[i + 2] === column && (!delayRows || row === undefined || delayRows[i / 3] === row)) return delays[i + 1];
  }
  return 0;
}

/**
 * file offset -> [column, row] of the first cell that shows the command: its lowest row (the first loop pass), then
 * its lowest column. The decoder reports a command by its offset, and a later loop pass shows the same offset again
 * further down; a stacked command (`stacked`: flat [fileOffset, column, row, ...]) counts like a row's first one.
 */
export function tfmxFirstCells(numChannels: number, rows: number, offsetAt: (row: number, ch: number) => number, stacked: readonly number[] = []): Map<number, [number, number]> {
  const cells = new Map<number, [number, number]>();
  const put = (offset: number, ch: number, row: number) => {
    const at = cells.get(offset);
    if (offset >= 0 && (!at || row < at[1] || (row === at[1] && ch < at[0]))) cells.set(offset, [ch, row]);
  };
  for (let ch = 0; ch < numChannels; ch++) for (let row = 0; row < rows; row++) put(offsetAt(row, ch), ch, row);
  for (let i = 0; i + 2 < stacked.length; i += 3) put(stacked[i], stacked[i + 1], stacked[i + 2]);
  return cells;
}

/**
 * The grid pattern of the pass of `step` that plays `elapsedMs` into the song (the decoder's own clock, which a seek and a
 * module reload keep), or -1. The decoder reports no pass number; it goes on counting when the song starts again.
 */
export function tfmxPassPattern(grid: Pick<TFMXNativeData, 'gridSteps' | 'gridPasses'>, step: number, elapsedMs = 0): number {
  const passes = grid.gridPasses ?? [], song = passes[passes.length - 1]?.end ?? 0;
  let pattern = grid.gridSteps.indexOf(step), nearest = Infinity;
  for (const pass of passes) {
    if (pass.step !== step) continue;
    const away = Math.abs((elapsedMs / 1000) % song - (pass.start + pass.end) / 2);
    const distance = Math.min(away, song - away);
    if (distance < nearest) { nearest = distance; pattern = pass.pattern; }
  }
  return pattern;
}

export function tfmxGridPositionAt(
  layout: Pick<UADEPatternLayout, 'getCellFileOffset' | 'numChannels'>,
  grid: Pick<TFMXNativeData, 'gridSteps' | 'gridPasses' | 'gridRowTicks' | 'gridChannelRowTicks' | 'gridStackOffsets'>,
  /** Rows of a grid pattern (the tracker pattern's length). */
  rowCount: (pattern: number) => number,
  step: number,
  offset: number,
  /** Ticks the voice still waits on the command (decoder tr.pattern.wait); -1 when unknown. */
  wait: number,
  elapsedMs?: number,
): TFMXGridPosition | null {
  const pattern = tfmxPassPattern(grid, step, elapsedMs);
  if (pattern < 0 || !layout.getCellFileOffset) return null;
  const rows = rowCount(pattern);
  const getOffset = layout.getCellFileOffset;
  const first = tfmxFirstCells(layout.numChannels, rows, (row, ch) => getOffset(pattern, row, ch) ?? -1, grid.gridStackOffsets?.[pattern]).get(offset);
  if (!first) return null;
  const [ch, row] = first;
  // The command's own column has its own rows and ticks (gridChannelRowTicks); the pattern's row is the row of
  // that tick in the pattern's longest column (gridRowTicks).
  const own = grid.gridChannelRowTicks?.[pattern]?.[ch];
  const ticks = grid.gridRowTicks[pattern];
  if (!own || !ticks || own[row] === undefined) return { pattern, row };
  let next = row + 1;
  while (next < own.length && (getOffset(pattern, next, ch) ?? -1) < 0) next++;
  const duration = next < own.length ? own[next] - own[row] : 0;
  // wait counts down from duration - 1 to 0 over the command's ticks.
  const target = wait < 0 || duration <= 0 ? own[row] : own[row] + Math.min(duration - 1, Math.max(0, duration - 1 - wait));
  let targetRow = 0;
  while (targetRow + 1 < ticks.length && ticks[targetRow + 1] <= target) targetRow++;
  return { pattern, row: targetRow };
}

/**
 * The row each column plays at pattern tick `tick` of a step (from the step's start, may be fractional):
 * every column has its own rows (TFMXNativeData.gridChannelRowTicks), so every column gets its own
 * fractional row, all from the one step tick the decoder counts. A column moves through a row in the time
 * the row lasts; it never waits, never steps back and never passes its own last row before the step ends.
 * undefined when the pattern has no tick tables.
 */
export function tfmxStepChannelRows(grid: Pick<TFMXNativeData, 'gridChannelRowTicks' | 'gridStepTicks'>, pattern: number, tick: number): number[] | undefined {
  const columns = grid.gridChannelRowTicks?.[pattern];
  const end = grid.gridStepTicks?.[pattern];
  if (!columns || end === undefined) return undefined;
  // Just short of the step's end: the row past a column's last one belongs to the next step.
  const at = Math.max(0, Math.min(tick, end - 1e-3));
  return columns.map((ticks) => rowAtChannelTick(ticks, end, at));
}

/**
 * Column rows from the decoder's own track positions (TFMXModulePosition.tracks: flat
 * [step, offset0, wait0, ...]), one call per position report. The tracks tell which step plays and how far
 * a new step already ran; the step's tick is then counted from the decoder's tick clock (`ticksPassed`
 * whole ticks since the report before, plus `tickPhase`, the part of the running tick already played,
 * tfmx_module_tick_clock). Every column's row is the row of that step tick in its own rows
 * (tfmxStepChannelRows). Returns the rows `aheadTicks` pattern ticks after the report (0: at the report),
 * for the frames between two reports.
 */
export function createTfmxTrackRows(): (
  grid: Pick<TFMXNativeData, 'gridChannelRowTicks' | 'gridStepTicks'>,
  pattern: number,
  tracks: readonly number[],
  tickPhase: number,
  /** Pattern ticks begun since the report before (tfmxTicksPassed); at the first report, since the song started. A tick can be shorter than the report interval (speed 0: 20 ms against 23), so a report can miss the first tick of a command. */
  ticksPassed: number,
) => TfmxRowsAt {
  let step = -1;
  let stepTick = 0;
  // Per track: the command it was on at the last report and the ticks it still waited there.
  const seen: { offset: number; wait: number }[] = [];
  return (grid, pattern, tracks, tickPhase, ticksPassed) => {
    // The step number stays when the song loops back to the step it is on (mdat.monkey island: one step of 3456 ticks,
    // then the same step again). Past its last tick the step has started again, like any new step.
    // A step no track ends (TFMXParser stepLen) starts again here only while a track runs: with every track stopped
    // the song is over, and the columns stay at the end (mdat.m.u.d.s-2).
    // shortcut: a song that starts again out of an endless step (mdat.gemz-gemz4) shows its first step one tick early, upgrade when the decoder reports the restart
    const end = grid.gridStepTicks?.[pattern] ?? 0;
    const runs = tracks.some((offset, i) => i % 2 === 1 && offset >= 0);
    if (tracks[0] !== step || (runs && end > 0 && stepTick + ticksPassed >= end)) {
      // A new step starts every track on the same tick, when the first track's pattern ended: the ticks of the new
      // step already played are the most any track has left after waiting out its old command. A track cut off in
      // the middle of a wait has none left by its own count (mdat.hbtitle step 3).
      let stepPlayed = 0;
      for (const at of seen) if (at && at.offset >= 0) stepPlayed = Math.max(stepPlayed, ticksPassed - at.wait - 1);
      // At the first report: the ticks begun since the song started.
      stepTick = step < 0 ? ticksPassed : stepPlayed;
      step = tracks[0];
    } else stepTick += ticksPassed;
    for (let t = 0; 2 + 2 * t < tracks.length; t++) seen[t] = { offset: tracks[1 + 2 * t], wait: tracks[2 + 2 * t] };
    const stepAt = stepTick + tickPhase;
    return (aheadTicks) => tfmxStepChannelRows(grid, pattern, stepAt + aheadTicks) ?? [];
  };
}

/** Pattern ticks begun between two position reports `dtSec` apart, from the decoder's tick clock (phase 0..1 at each report, tick length). */
export function tfmxTicksPassed(dtSec: number, tickSec: number, phaseBefore: number, phaseNow: number): number {
  return Math.max(0, Math.round(dtSec / tickSec + phaseBefore - phaseNow));
}

/** Column rows, each column in its own rows, `aheadTicks` pattern ticks after one position report (createTfmxTrackRows). */
export type TfmxRowsAt = (aheadTicks: number) => number[];

/**
 * The column rows on the audio clock. Position reports come every 1024 samples and reach the display
 * in bursts, one or two per frame; drawn as they arrive, a column moved 0, 1 or 2 reports per frame.
 * Each report is kept with the audio time it belongs to (`at`, seconds), its tick phase and tick
 * length; a frame reads the rows at its own audio time `t` from the report of the tick `t` is in: the
 * next report, run back, once its tick has begun (a report run on past its tick end overshoots a track
 * that changes column there); else the last report at or before `t`, run on by the time since (at most
 * `maxAheadSec`, so a stopped song holds). Times going back (a new context) start over.
 */
export function createTfmxRowTimeline(maxAheadSec = 0.05): {
  /** `pattern`: the grid pattern the report is in; a frame reads it from the same report as its rows (patternAt). */
  push(at: number, tickPhase: number, tickSec: number, rows: TfmxRowsAt, pattern?: number): void;
  /** Empty before the first report. */
  rowsAt(t: number): number[];
  /** The grid pattern of the report rowsAt(t) reads: rows and pattern change in the same frame at a step change. */
  patternAt(t: number): number | undefined;
} {
  let queue: { at: number; phase: number; tickSec: number; rows: TfmxRowsAt; pattern?: number }[] = [];
  // The report a frame at `t` reads, and how far (ticks) to run it.
  const entryAt = (t: number) => {
    while (queue.length > 1 && queue[1].at <= t) queue.shift();
    const r = queue[0], next = queue[1];
    if (next && t >= next.at - next.phase * next.tickSec) return { entry: next, ahead: (t - next.at) / next.tickSec };
    return r ? { entry: r, ahead: Math.min(Math.max(0, t - r.at), maxAheadSec) / r.tickSec } : null;
  };
  return {
    push(at, phase, tickSec, rows, pattern) {
      if (queue.length > 0 && at < queue[queue.length - 1].at) queue = [];
      queue.push({ at, phase, tickSec, rows, pattern });
      if (queue.length > 256) queue.shift();
    },
    rowsAt(t) {
      const e = entryAt(t);
      return e ? e.entry.rows(e.ahead) : [];
    },
    patternAt(t) {
      return entryAt(t)?.entry.pattern;
    },
  };
}

/**
 * Column rows for the UADE route, which has no decoder position: only the parser's timing table
 * (TrackerSong.tfmxTimingTable, rows in time order with their 50 Hz jiffy) and the audio time in
 * jiffies. `at` is the table entry playing; its step starts at the step's first entry. Same rows as
 * the native route (tfmxStepChannelRows on the step's tick); undefined when the step has no tick tables.
 */
export function tfmxTimingChannelRows(
  table: readonly { patternIndex: number; row: number; cumulativeJiffies: number }[],
  at: number,
  jiffies: number,
  grid: Pick<TFMXNativeData, 'gridChannelRowTicks' | 'gridStepTicks' | 'gridJiffiesPerTick'>,
): number[] | undefined {
  const pattern = table[at].patternIndex;
  // shortcut: step start = its row 0 entry, exact while row 0 plays on decoder tick 0 (a step's first command); store the step start jiffy in the table if a step ever starts later
  let first = at;
  while (first > 0 && table[first].row > 0) first--; // not by pattern: a step can follow itself
  const jiffiesPerTick = grid.gridJiffiesPerTick?.[pattern];
  if (!jiffiesPerTick) return undefined;
  return tfmxStepChannelRows(grid, pattern, (jiffies - table[first].cumulativeJiffies) / jiffiesPerTick);
}
