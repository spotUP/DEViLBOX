/**
 * Where a WASM engine's song is in the pattern grid, for this frame. One owner for both drawing paths of
 * PatternEditorCanvas: the worker renderer, and the main-thread one on phones.
 */
import { rowAhead, sharedRowOfChannels, type RowProgressClock } from '@engine/rowProgressClock';
import { resolveWasmPattern, type WasmPatternResult } from './wasmPatternHold';

export interface WasmPosition {
  active: boolean;
  row: number;
  songPos: number;
  channelRows: number[];
  channelRowsAt?: (nowMs: number) => number[];
  songPosAt?: (nowMs: number) => number | undefined;
}

/** Each channel's own play row (TFMX), or undefined when every channel follows the shared row. */
export function wasmChannelRows(
  pos: WasmPosition, ownRowClocks: boolean, smooth: boolean, now: number,
  clock: (rows: readonly number[], now: number) => number[],
): number[] | undefined {
  if (!pos.active || pos.channelRows.length === 0 || !ownRowClocks) return undefined;
  // The engine's own rows for this frame (TFMX: the decoder's tick clock on the audio clock); without them the reports run on the frame clock.
  const frameRows = pos.channelRowsAt?.(now);
  const exact = frameRows?.length ? frameRows : undefined;
  return smooth ? exact ?? clock(pos.channelRows, now) : (exact ?? pos.channelRows).map(Math.floor);
}

/** The shared row, its progress 0..1 and the pattern. */
export function wasmGridPosition(
  pos: WasmPosition, channelRows: number[] | undefined, now: number, rowClock: RowProgressClock,
  song: { patternOrder: number[]; held: number | null; fallback: number; rowsOf?: (pattern: number) => number | undefined },
): { row: number; rowProgress: number; scroll: number; resolved: WasmPatternResult } {
  const clock = rowClock.update(pos.row, now);
  // Column rows on the tick clock (TFMX): the centre row reads the same rows, or it lags the columns.
  const shared = channelRows && sharedRowOfChannels(channelRows);
  // Row and pattern come from the SAME clock, see wasmPatternHold.ts. The engine's pattern for this frame, when it
  // has one on the clock of its rows (TFMX): the reported one leads the ear.
  const resolved = resolveWasmPattern({ songPos: pos.songPosAt?.(now) ?? pos.songPos, ...song });
  // The clock runs on while the engine's row report is late: the row it reached, within the pattern's rows.
  const own = rowAhead(pos.row, clock, song.rowsOf?.(resolved.pattern) ?? 0);
  return { row: shared ? shared.row : own.row, rowProgress: own.progress, scroll: shared ? shared.progress : own.progress, resolved };
}
