/**
 * Song load: the share of the sound thread's time the playing song uses.
 *
 * Source: workletProfiler's running total of milliseconds per worklet
 * processor. One second of sound has 1000 ms of thread time, so ms per second
 * / 10 is a percentage, and at 100 % the thread cannot keep up.
 *
 * Song or app is measured, not listed by name: what a processor costs while
 * the song is stopped is the app's own (it runs anyway); what it costs above
 * that while playing is the song's.
 *
 * Pure, so the limits are testable without an AudioContext.
 */

/** Warning and error limits, in percent. Chosen, not measured: Chrome's own nodes come on top of the reading. */
export const SONG_LOAD_WARNING = 50;
export const SONG_LOAD_ERROR = 80;

/** Running totals (ms per processor index) at one moment. */
export interface WorkletTimes { atMs: number; ms: number[] }

/** Milliseconds per second per processor between two totals; null when no time passed. */
export function workletRates(from: WorkletTimes, to: WorkletTimes): number[] | null {
  const seconds = (to.atMs - from.atMs) / 1000;
  if (!(seconds > 0)) return null;
  return to.ms.map((ms, i) => Math.max(0, ms - (from.ms[i] ?? 0)) / seconds);
}

/** The lower of two stopped-song readings per processor: a ring-out after stop must not count as the app's. */
export function lowerRest(known: number[] | null, next: number[]): number[] {
  if (!known) return next;
  return next.map((v, i) => Math.min(v, known[i] ?? 0));
}

export interface SongLoad {
  /** Whole percent of the sound thread, song only. May pass 100 when the thread is behind. */
  percent: number;
  /** What the same processors cost with the song stopped, whole percent. */
  appPercent: number;
  /** The processor that costs the song most, when any costs anything. */
  top: { processor: string; percent: number } | null;
}

export function songLoad(playing: number[], rest: number[] | null, names: string[]): SongLoad {
  let song = 0; let app = 0; let topMs = 0; let topIndex = -1;
  playing.forEach((ms, i) => {
    const restMs = Math.min(ms, rest?.[i] ?? 0);
    const own = ms - restMs;
    song += own; app += restMs;
    if (own > topMs) { topMs = own; topIndex = i; }
  });
  return {
    percent: Math.round(song / 10),
    appPercent: Math.round(app / 10),
    top: topIndex < 0 ? null : { processor: names[topIndex] ?? 'not named yet', percent: Math.round(topMs / 10) },
  };
}

export function songLoadTone(percent: number): 'normal' | 'warning' | 'error' {
  return percent >= SONG_LOAD_ERROR ? 'error' : percent >= SONG_LOAD_WARNING ? 'warning' : 'normal';
}

/** Tooltip, in plain words, with the limits of the reading. */
export function songLoadTitle(load: SongLoad | null): string {
  const limits = 'Share of the time the sound thread has; at 100 % the sound breaks up. '
    + 'Only sound engines running as worklets are measured: the browser\'s own filters, reverbs and mixers are not seen, so the true load is higher.';
  if (!load) return `Song load: measured while a song plays. ${limits}`;
  const top = load.top ? ` Costliest sound engine: ${load.top.processor} (${load.top.percent} %).` : '';
  const app = load.appPercent > 0 ? ` The app itself uses ${load.appPercent} % with the song stopped, not counted here.` : '';
  return `Song load: ${load.percent} %.${top}${app} ${limits}`;
}
