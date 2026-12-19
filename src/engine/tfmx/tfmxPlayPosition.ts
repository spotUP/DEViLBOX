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
  /** TFMXNativeData.gridStackOffsets: the commands stacked after a row's first one. */
  stackOffsets?: readonly (readonly number[])[],
  /** TFMXNativeData.gridDelays: the commands that play after their row's own tick. */
  delays?: readonly (readonly number[])[],
  /** TFMXNativeData.gridDelayRows: the row of each gridDelays entry. */
  delayRows?: readonly (readonly number[])[],
): TFMXGridPosition | null {
  const pattern = gridSteps.indexOf(step);
  if (pattern < 0 || !layout.getCellFileOffset) return null;
  const ticks = gridRowTicks[pattern];
  const rows = rowCount(pattern);
  const stacked = stackOffsets?.[pattern] ?? [];
  const getOffset = layout.getCellFileOffset;
  const first = tfmxFirstCells(layout.numChannels, rows, (row, ch) => getOffset(pattern, row, ch) ?? -1, stacked).get(offset);
  if (!first) return null;
  const [ch, row] = first;
  if (!ticks || wait < 0) return { pattern, row };
  // The command's ticks run to the tick of the voice's next command: a later tick group of its own row,
  // else the first command of the next row that holds one.
  const tickOf = (at: number, o: number): number => ticks[at] + tfmxCommandDelay(delays?.[pattern], o, ch, delayRows?.[pattern], at);
  const tick = tickOf(row, offset);
  let nextTick = Infinity;
  for (let i = 0; i + 2 < stacked.length; i += 3) {
    if (stacked[i + 1] === ch && stacked[i + 2] === row && tickOf(row, stacked[i]) > tick) nextTick = Math.min(nextTick, tickOf(row, stacked[i]));
  }
  if (nextTick === Infinity) {
    let next = row + 1;
    while (next < rows && (layout.getCellFileOffset(pattern, next, ch) ?? -1) < 0) next++;
    if (next < rows) nextTick = tickOf(next, layout.getCellFileOffset(pattern, next, ch));
  }
  const duration = nextTick === Infinity ? 0 : nextTick - tick;
  if (duration <= 0) return { pattern, row };
  // wait counts down from duration - 1 to 0 over the command's ticks.
  const target = tick + Math.min(duration - 1, Math.max(0, duration - 1 - wait));
  // The row that tick is in: a row can span several ticks (TFMXNativeData.gridTicksPerRow).
  let targetRow = row;
  while (targetRow + 1 < rows && ticks[targetRow + 1] <= target) targetRow++;
  return { pattern, row: targetRow };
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
    // A run's row carries its command's delay as a fraction of the row (tfmxColumnRuns).
    const base = Math.floor(row);
    if (!rowTicks || rowTicks[base] === undefined) return base;
    const delay = Math.round((row - base) * ((rowTicks[1] ?? 0) - rowTicks[0]));
    // Pattern tick the column is on: its command's tick (the row's tick plus the command's delay) plus the decoder ticks since it read it.
    return rowAtTick(rowTicks, base, rowTicks[base] + delay + (tick - runTick));
  });
}

/** The fractional row of pattern tick `local`, at or after `row` (rows are pattern ticks, rowTicks[row]). */
function rowAtTick(rowTicks: readonly number[], row: number, local: number): number {
  let at = row;
  while (at + 1 < rowTicks.length && rowTicks[at + 1] <= local) at++;
  // The last row is as long as the row before it: it runs on to the pattern's end and does not stand still.
  const span = at + 1 < rowTicks.length ? rowTicks[at + 1] - rowTicks[at] : at > 0 ? rowTicks[at] - rowTicks[at - 1] : 0;
  return span > 0 ? at + Math.min(1, (local - rowTicks[at]) / span) : at;
}

/**
 * Column rows from the decoder's own track positions (TFMXModulePosition.tracks: flat
 * [step, offset0, wait0, ...]), one call per position report at audio time `ms`. A column shows the
 * command its track is on: the row of that command's file offset, plus the ticks of its wait already
 * played (the wait counts down from the value it had when the track came to the command), plus
 * `tickPhase`, the part of the running tick the decoder has played (tfmx_module_tick_clock, 0..1).
 * The phase is the decoder's: guessed here from report times and a 20 ms jiffy it ran a sawtooth
 * (turrican 2 level 0-intro ticks every 81 ms, the guess said 100) and the columns stepped back.
 * Returns the rows `aheadTicks` pattern ticks after the report (0: at the report), for the frames
 * between two reports. So a column moves exactly when its track does, loops when its track loops,
 * and no column runs on a clock of its own (the parser's time model drifted from the decoder, kept
 * running past track loops, and held columns still while their tracks played on).
 *
 * Several tracks can show commands in one column (a column is a Paula voice): the column's owner track
 * (the rows of its TFMXNativeData.gridChannelRuns, tfmxColumnRuns) drives it; another track only while
 * no owner command plays. A column no track is in (idle, or a track held over from the step before,
 * whose pattern this step's grid does not show) stays on its row, and rests on row 0 in a new step.
 */
export function createTfmxTrackRows(): (
  layout: Pick<UADEPatternLayout, 'getCellFileOffset' | 'numChannels'>,
  grid: Pick<TFMXNativeData, 'gridRowTicks' | 'gridChannelRuns' | 'gridJiffiesPerTick' | 'gridStackOffsets' | 'gridDelays' | 'gridDelayRows'>,
  pattern: number,
  /** Rows of the grid pattern (the tracker pattern's length). */
  rowCount: number,
  tracks: readonly number[],
  tickPhase: number,
  /** Pattern ticks begun since the report before (tfmxTicksPassed); at the first report, since the song started. A tick can be shorter than the report interval (speed 0: 20 ms against 23), so a report can miss the first tick of a command. */
  ticksPassed: number,
) => TfmxRowsAt {
  let cells = new Map<number, [number, number]>();
  let cellsOf: { layout: unknown; pattern: number; rowCount: number } | null = null;
  let step = -1;
  let stepTick = 0;
  let rows: number[] = [];
  // Per track: the command it is on and its wait when it came there (top).
  const seen: { offset: number; wait: number; top: number }[] = [];
  let last: { rowsAt: TfmxRowsAt; phase: number } | null = null;
  return (layout, grid, pattern, rowCount, tracks, tickPhase, ticksPassed) => {
    // A new tick: the columns stand where the display ran the last report to (the start of this tick), so a column its track has left rests there and does not step back to where the last report saw it.
    if (last && ticksPassed > 0) rows = last.rowsAt(ticksPassed - last.phase);
    if (!cellsOf || cellsOf.layout !== layout || cellsOf.pattern !== pattern || cellsOf.rowCount !== rowCount) {
      cells = tfmxFirstCells(layout.numChannels, rowCount, (row, ch) => layout.getCellFileOffset?.(pattern, row, ch) ?? -1, grid.gridStackOffsets?.[pattern]);
      cellsOf = { layout, pattern, rowCount };
    }
    // A new step starts every track on the same tick, when the first track's pattern ended: the ticks of the new step
    // already played are the most any track has left after waiting out its old command. A track cut off in the middle
    // of a wait has none left by its own count, and ran one row late for the whole step when a report missed the step's
    // first tick (mdat.hbtitle step 3: columns 2 and 3 one row behind, a 0.17 row back-step where the hi-hat looped).
    let stepPlayed = -1;
    if (tracks[0] !== step || rows.length !== layout.numChannels) {
      if (tracks[0] !== step) for (const at of seen) if (at && at.offset >= 0) stepPlayed = Math.max(stepPlayed, ticksPassed - at.wait - 1, 0);
      // The tick of the step now playing: at a new step the ticks it has played, at the first report the ticks begun since the song started.
      if (tracks[0] !== step) stepTick = step < 0 ? ticksPassed : Math.max(stepPlayed, 0);
      else stepTick += ticksPassed;
      step = tracks[0];
      rows = new Array<number>(layout.numChannels).fill(0);
    } else stepTick += ticksPassed;
    const stepAt = stepTick + tickPhase;
    const rowTicks = grid.gridRowTicks[pattern];
    const runs = grid.gridChannelRuns?.[pattern];
    // Per playing track: its column, whether it owns the column, the command's row, and the pattern tick it is at (-1: the pattern has no tick table).
    const playing: [ch: number, owns: boolean, cellRow: number, tick: number][] = [];
    for (let t = 0; 2 + 2 * t < tracks.length; t++) {
      const offset = tracks[1 + 2 * t], wait = tracks[2 + 2 * t];
      let at = seen[t];
      // A new command, or the same one read again (a loop onto itself starts its wait again).
      // A new command: the track waited out the old one (its wait, then the tick that reads on); the ticks passed beyond that it has played of this one.
      // The first report of a song: every track read its command on tick 0, and the ticks begun since have counted its wait down already (mdat.hbtitle ticks every 20 ms, the first report comes at 23: the long-wait tracks ran one tick late until their next command, and a column stepped back 0.125 row where a track that had read on left it to one of them).
      if (!at || at.offset !== offset || wait > at.wait) at = seen[t] = { offset, wait, top: wait + (stepPlayed >= 0 ? stepPlayed : !at ? ticksPassed : at.offset >= 0 ? Math.max(0, ticksPassed - at.wait - 1) : 0) };
      else at.wait = wait;
      const cell = offset >= 0 ? cells.get(offset) : undefined;
      if (!cell) continue;
      const [ch, cellRow] = cell;
      const owned = runs?.[ch];
      let owns = !owned || owned.length === 0;
      for (let i = 1; !owns && owned && i < owned.length; i += 2) owns = Math.floor(owned[i]) === cellRow;
      playing.push([ch, owns, cellRow, rowTicks && rowTicks[cellRow] !== undefined ? rowTicks[cellRow] + tfmxCommandDelay(grid.gridDelays?.[pattern], offset, ch, grid.gridDelayRows?.[pattern], cellRow) + (at.top - wait) + tickPhase : -1]);
    }
    const held = rows;
    const rowsAt: TfmxRowsAt = (aheadTicks, shared) => {
      const owner: (number | undefined)[] = [];
      const other: (number | undefined)[] = [];
      for (const [ch, owns, cellRow, tick] of playing) {
        const into = owns ? owner : other;
        into[ch] = Math.max(into[ch] ?? -1, tick >= 0 && rowTicks ? rowAtTick(rowTicks, cellRow, tick + aheadTicks) : cellRow);
      }
      if (!shared) return held.map((row, ch) => owner[ch] ?? other[ch] ?? row);
      // One row for the whole grid: the step's own tick, counted from the decoder's tick clock. No track's row serves:
      // a track that loops is behind the step, and one that stopped holds at its last command.
      const row = rowTicks && rowTicks.length > 0 ? rowAtTick(rowTicks, 0, stepAt + aheadTicks) : Math.max(0, ...held);
      return held.map(() => row);
    };
    rows = rowsAt(0);
    last = { rowsAt, phase: tickPhase };
    return rowsAt;
  };
}

/** Pattern ticks begun between two position reports `dtSec` apart, from the decoder's tick clock (phase 0..1 at each report, tick length). */
export function tfmxTicksPassed(dtSec: number, tickSec: number, phaseBefore: number, phaseNow: number): number {
  return Math.max(0, Math.round(dtSec / tickSec + phaseBefore - phaseNow));
}

/**
 * Column rows `aheadTicks` pattern ticks after one position report (createTfmxTrackRows). With `shared` every
 * column is on one row, the furthest playing track's: the grid scrolls as one, as a tracker's does (owner
 * 2026-12-18: columns each on their own track's row stopped, jumped and slid out of the grid one by one).
 */
export type TfmxRowsAt = (aheadTicks: number, shared?: boolean) => number[];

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
 * jiffies. `at` is the table entry playing; its step starts at the step's first entry. Same model as
 * the native route (tfmxChannelRowsAt on the step's decoder tick); undefined when the step has no runs.
 */
export function tfmxTimingChannelRows(
  table: readonly { patternIndex: number; cumulativeJiffies: number }[],
  at: number,
  jiffies: number,
  grid: Pick<TFMXNativeData, 'gridRowTicks' | 'gridChannelRuns' | 'gridJiffiesPerTick'>,
): number[] | undefined {
  const pattern = table[at].patternIndex;
  // shortcut: step start = its row 0 entry, exact while row 0 plays on decoder tick 0 (a step's first command); store the step start jiffy in the table if a step ever starts later
  let first = at;
  while (first > 0 && table[first - 1].patternIndex === pattern) first--;
  const runs = grid.gridChannelRuns?.[pattern];
  const jiffiesPerTick = grid.gridJiffiesPerTick?.[pattern];
  if (!runs || !jiffiesPerTick) return undefined;
  return tfmxChannelRowsAt(runs, (jiffies - table[first].cumulativeJiffies) / jiffiesPerTick, grid.gridRowTicks[pattern]);
}

/**
 * The play runs of one grid step's columns (TFMXNativeData.gridChannelRuns): flat [decoderTick, row, ...]
 * per column, sorted by tick. `trackRuns[track]` is that track's decoder walk (tfmxTrackTiming runs: flat
 * [fileOffset, tick, ...]) or null; `offsetMap[column][row]` is the file offset a row shows (-1: none), and
 * `stackOffsets` (flat [fileOffset, column, row, ...]) the commands stacked in a row after its first;
 * runs at or after `stepLen` (the step's end) are dropped. A command that plays after its row's own tick
 * (`delays`: flat [fileOffset, delay, column, ...], with `ticksPerRow` ticks a row) gets the row plus that part
 * of a row, so the column is at the command's own tick when the track reads it and never steps back to the row's top.
 *
 * A column is a Paula voice, so several tracks can show commands in it (mdat.hbtitle step 4: a hi-hat track
 * looping every 8 ticks and a snare track both play voice 3). Only the track whose commands reach furthest
 * down the column drives it: with every track driving it, the short loop pulled the column back to its top
 * in the middle of the other track's notes, long before the step ended.
 */
export function tfmxColumnRuns(
  trackRuns: readonly (readonly number[] | null)[],
  offsetMap: readonly (readonly number[])[],
  stepLen: number,
  stackOffsets: readonly number[] = [],
  delays: readonly number[] = [],
  ticksPerRow = 1,
  /** The row of each `delays` entry (TFMXNativeData.gridDelayRows). */
  delayRows?: readonly number[],
): number[][] {
  const rowOf = tfmxFirstCells(offsetMap.length, Math.max(0, ...offsetMap.map((offs) => offs.length)), (row, ch) => offsetMap[ch][row] ?? -1, stackOffsets);
  // perTrack[track][column] = that track's [tick, row] runs in the column
  const perTrack = trackRuns.map((runs) => {
    const cols: [number, number][][] = offsetMap.map(() => []);
    for (let i = 0; runs && i + 1 < runs.length; i += 2) {
      const at = rowOf.get(runs[i]);
      if (at && runs[i + 1] < stepLen) cols[at[0]].push([runs[i + 1], at[1] + tfmxCommandDelay(delays, runs[i], at[0], delayRows, at[1]) / ticksPerRow]);
    }
    return cols;
  });
  const furthest = (runs: readonly [number, number][]) => Math.max(-1, ...runs.map((r) => r[1]));
  return offsetMap.map((_, ch) => {
    let owner: [number, number][] = [];
    for (const cols of perTrack) if (furthest(cols[ch]) > furthest(owner)) owner = cols[ch];
    return [...owner].sort((a, b) => a[0] - b[0]).flat();
  });
}
