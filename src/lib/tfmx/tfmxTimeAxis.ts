/**
 * The TFMX time axis (owner 2026-12-20, model "tfmx-a"): one vertical scale for every track, in the pattern
 * editor and in the arrangement. A TFMX song position has no length of its own and a command can wait any number
 * of ticks, so the only scale all tracks share is the song's tick clock (tfmxSongWalk.ts).
 *
 * The ruler is a reading aid only: one ruler row is a whole part or multiple of the song's most used wait that
 * scrolls at an ordinary module's pace (tfmxRulerUnit), chosen from the song's bytes.
 * No command is moved to a ruler row; every command keeps the tick the decoder runs it on.
 *
 * Kept apart from the views, so another display model can be built beside it.
 */
import type { TFMXNativeData } from '@/types/tfmxNative';
import type { TfmxWalk, TfmxWalkEvent, TfmxWalkVisit } from './tfmxSongWalk';

/** Ticks the track stays on a command: its wait plus the tick it runs on; 0 for a command that takes no time. */
export const tfmxEventTicks = (e: Pick<TfmxWalkEvent, 'aa' | 'bb' | 'ee'>): number =>
  e.aa >= 0x7f && e.aa < 0xc0 ? e.ee + 1 : e.aa === 0xf3 ? e.bb + 1 : 0;

/** Jiffies (1/50 s) a ruler row may last at most: a row of a module at speed 6, the pace other formats scroll at. */
export const TFMX_ROW_JIFFIES = 6;

/** Jiffies one tick lasts for most of the song's ticks (TfmxWalk.tempo: [tick, seconds per tick] from that tick on). */
export function tfmxJiffiesPerTick(walk: Pick<TfmxWalk, 'tempo' | 'ticks'>): number {
  const spans = new Map<number, number>();
  walk.tempo.forEach(([tick, seconds], i) => spans.set(seconds, (spans.get(seconds) ?? 0) + Math.max(0, (walk.tempo[i + 1]?.[0] ?? walk.ticks) - tick)));
  return ([...spans].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 1 / 50) * 50;
}

/**
 * One ruler row in ticks. A row is one row height on screen, so its length in time is the scroll speed: the unit
 * is chosen so a row lasts at most TFMX_ROW_JIFFIES and more than half of that (8.3 to 16.7 rows a second), like
 * a module at speed 3 to 6. The song's most used wait alone gave rows of 2 to 300 jiffies: 0.17 to 25 rows a
 * second (owner 2026-12-20: "some of them scroll extremely slowly all of them scroll slowly").
 * Of the units in that range the longest that divides the most used wait, or is a multiple of it, is taken, so
 * the commands still fall on ruler rows; when none does, the longest unit. A tick longer than TFMX_ROW_JIFFIES
 * gives one tick per row: a row cannot be shorter than a tick. Read from the song's bytes alone.
 */
export function tfmxRulerUnit(walk: Pick<TfmxWalk, 'events' | 'tempo' | 'ticks'>): number {
  const waits = new Map<number, number>();
  for (const e of walk.events) {
    const ticks = tfmxEventTicks(e);
    if (ticks) waits.set(ticks, (waits.get(ticks) ?? 0) + 1);
  }
  // The most used wait of the commands the song plays; of equally used ones the shortest; 1 for a song with no wait.
  const wait = [...waits].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 1;
  const most = Math.max(1, Math.floor(TFMX_ROW_JIFFIES / tfmxJiffiesPerTick(walk) + 1e-9));
  let unit = 1;
  for (let c = 1; c <= most; c++) if (wait % c === 0 || c % wait === 0) unit = c;
  return unit * 2 > most ? unit : most;
}

/** Ruler rows of one played trackstep line; the last one is shorter when the line is no whole number of rows. Row numbers restart at each line. */
export const tfmxRulerRows = (visit: Pick<TfmxWalkVisit, 'ticks'>, unit: number): number => Math.ceil(visit.ticks / unit);

/** The played line a song tick is in and the tick within it; undefined past the walk. */
export function tfmxVisitAtTick(walk: Pick<TfmxWalk, 'visits'>, tick: number): { visit: number; tick: number } | undefined {
  const visit = walk.visits.findIndex((v) => tick >= v.tick && tick < v.tick + v.ticks);
  return visit < 0 ? undefined : { visit, tick: tick - walk.visits[visit].tick };
}

/** The walk's commands per track, in play order: one lane of the pattern editor each. Tracks that play nothing have no lane. */
export function tfmxLanes(walk: Pick<TfmxWalk, 'events'>): Map<number, TfmxWalkEvent[]> {
  const lanes = new Map<number, TfmxWalkEvent[]>();
  for (const e of walk.events) (lanes.get(e.track) ?? lanes.set(e.track, []).get(e.track)!).push(e);
  return new Map([...lanes].sort((a, b) => a[0] - b[0]));
}

/** The visit a player that was in visit `from` is in when it reports trackstep line `step`: the same visit while
 *  the line has not changed, else the next visit of that line, else (the song started again) the first one.
 *  -1 when the song never plays that line. `restarted`: the player's row in the line went back, so a line the
 *  song plays twice in a row has begun again; the next visit is taken when it is that same line. */
export function tfmxFollowVisit(walk: TfmxWalk, step: number, from: number, shown?: (visit: number) => boolean, restarted = false): number {
  const { visits } = walk;
  const fits = (i: number) => visits[i]?.step === step && (!shown || shown(i));
  if (fits(from) && !(restarted && fits(from + 1))) return from;
  for (let i = Math.max(0, from + 1); i < visits.length; i++) if (fits(i)) return i;
  return visits.findIndex((_, i) => fits(i));
}

type GridPlaces = Pick<TFMXNativeData, 'gridSteps' | 'gridPasses' | 'gridRowTicks'>;

/** The grid position and row that show song tick `tick`: the pattern of the played line the tick is in (of its own
 *  pass, where a line has one grid pattern per pass) and the last row that starts at or before the tick. */
export function tfmxGridPlaceOfTick(walk: Pick<TfmxWalk, 'visits'>, native: GridPlaces, tick: number): { position: number; row: number } | undefined {
  const at = tfmxVisitAtTick(walk, tick);
  if (!at) return undefined;
  const position = native.gridPasses?.[at.visit]?.pattern ?? native.gridSteps.indexOf(walk.visits[at.visit].step);
  const rows = native.gridRowTicks[position];
  if (position < 0 || !rows) return undefined;
  let row = 0;
  for (let r = 0; r < rows.length && rows[r] <= at.tick; r++) row = r;
  return { position, row };
}

/** The song tick the arrangement shows for a grid row: the tick the row starts at, never past its line's last tick. */
export function tfmxTickOfGridRow(visit: Pick<TfmxWalkVisit, 'tick' | 'ticks'>, rowTicks: readonly number[] | undefined, row: number): number {
  return visit.tick + Math.min(rowTicks?.[row] ?? 0, Math.max(0, visit.ticks - 1));
}

/** The tick shown `seconds` after the player reported a row that starts at `from`: it runs on at the song's tempo and
 *  waits just before `next`, the start of the following row, until the player reports that one. */
export function tfmxGlideTick(from: number, next: number, seconds: number, secondsPerTick: number): number {
  if (!(next > from) || !(secondsPerTick > 0) || !(seconds > 0)) return from;
  return Math.min(from + seconds / secondsPerTick, next);
}

/** How far below its own top edge the label of a block (or of a trackstep line) is drawn, in pixels: 0 while the
 *  top edge is in view; once it has left at the top of the view, as far as keeps the label at the top of the
 *  visible part, and never past the block's own end (`room`: the label's height). */
export function tfmxLabelDrop(top: number, height: number, room: number): number {
  return Math.max(0, Math.min(-top, height - room));
}
