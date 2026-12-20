/**
 * The TFMX time axis (owner 2026-12-20, model "tfmx-a"): one vertical scale for every track, in the pattern
 * editor and in the arrangement. A TFMX song position has no length of its own and a command can wait any number
 * of ticks, so the only scale all tracks share is the song's tick clock (tfmxSongWalk.ts).
 *
 * The ruler is a reading aid only: one ruler row is the song's most used wait, chosen from the song's bytes.
 * No command is moved to a ruler row; every command keeps the tick the decoder runs it on.
 *
 * Kept apart from the views, so another display model can be built beside it.
 */
import type { TfmxWalk, TfmxWalkEvent, TfmxWalkVisit } from './tfmxSongWalk';

/** Ticks the track stays on a command: its wait plus the tick it runs on; 0 for a command that takes no time. */
export const tfmxEventTicks = (e: Pick<TfmxWalkEvent, 'aa' | 'bb' | 'ee'>): number =>
  e.aa >= 0x7f && e.aa < 0xc0 ? e.ee + 1 : e.aa === 0xf3 ? e.bb + 1 : 0;

/** One ruler row in ticks: the most used wait of the commands the song plays; of equally used ones the shortest; 1 for a song with no wait. */
export function tfmxRulerUnit(walk: Pick<TfmxWalk, 'events'>): number {
  const waits = new Map<number, number>();
  for (const e of walk.events) {
    const ticks = tfmxEventTicks(e);
    if (ticks) waits.set(ticks, (waits.get(ticks) ?? 0) + 1);
  }
  return [...waits].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 1;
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
 *  -1 when the song never plays that line. */
export function tfmxFollowVisit(walk: TfmxWalk, step: number, from: number): number {
  const { visits } = walk;
  if (visits[from]?.step === step) return from;
  for (let i = Math.max(0, from + 1); i < visits.length; i++) if (visits[i].step === step) return i;
  return visits.findIndex((v) => v.step === step);
}
