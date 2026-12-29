/**
 * Sound load: the share of its time the whole sound thread is busy, the
 * browser's own filters, gains and reverbs included. At 100 % it cannot keep up.
 *
 * Until 2026-12-29 this counted worklets only and read 6 % while the sound
 * broke up: the browser's own nodes were most of the work.
 *
 * Source: workletProfiler times every quantum (128 frames) from the first
 * worklet call in it to the last. Browser nodes ahead of the first call lie
 * between two quanta, in the pause. The device asks for
 * `callbackFrames` at a time; the thread calculates those quanta back to back
 * and then sleeps, so inside a request that pause is work, and only the pause
 * before a request's first quantum also holds the sleep. All quanta are timed,
 * not one per request: many engines calculate 256 frames in every second one.
 * The clock ticks in whole milliseconds, so only averages mean anything.
 *
 * Pure, so the limits are testable without an AudioContext.
 */

/** Warning and error limits, in percent of the whole thread. Chosen, not measured. The reading is an average: peaks lie above it. */
export const SONG_LOAD_WARNING = 70;
export const SONG_LOAD_ERROR = 90;

const QUANTUM_FRAMES = 128;

/** Running totals (ms per processor index) at one moment. */
export interface WorkletTimes { atMs: number; ms: number[] }

/** Running totals of the whole thread at one moment. */
export interface ThreadTimes {
  atMs: number;
  sampleRate: number;
  /** Frames the device asks for at a time. */
  callbackFrames: number;
  /** Three numbers per frame position in the request: ms from first to last worklet call, ms of pause before the first, how many. */
  quanta: number[];
  /** Worklet message handlers: same thread, between the quanta. */
  messageMs: number;
}

/** Milliseconds per second per processor between two totals; null when no time passed. */
export function workletRates(from: WorkletTimes, to: WorkletTimes): number[] | null {
  const seconds = (to.atMs - from.atMs) / 1000;
  if (!(seconds > 0)) return null;
  return to.ms.map((ms, i) => Math.max(0, ms - (from.ms[i] ?? 0)) / seconds);
}

/**
 * Can work be told from sleep? Not when the device asks for one quantum at a
 * time (every pause holds sleep), nor when the browser resamples to a device of
 * another rate: the request is then no whole number of frames, and its rounded
 * size (236 for 235.2) lets the positions drift.
 */
export function threadLoadMeasurable({ callbackFrames, sampleRate }: Pick<ThreadTimes, 'callbackFrames' | 'sampleRate'>): boolean {
  return callbackFrames > QUANTUM_FRAMES && (callbackFrames % 8 === 0 || callbackFrames % (sampleRate / 100) === 0);
}

/** Busy share of the sound thread between two totals, in percent; null when it cannot be measured. */
export function threadLoad(from: ThreadTimes, to: ThreadTimes): number | null {
  const size = to.callbackFrames;
  const elapsedMs = to.atMs - from.atMs;
  if (from.callbackFrames !== size || !(elapsedMs > 0) || !threadLoadMeasurable(to)) return null;
  const diff = (i: number) => to.quanta[i] - from.quanta[i];
  const pause: number[] = []; const count: number[] = [];
  let spanMs = 0; let pauseMs = 0; let quanta = 0;
  for (let p = 0; p < size; p++) {
    spanMs += diff(p * 3);
    pauseMs += pause[p] = diff(p * 3 + 1);
    quanta += count[p] = diff(p * 3 + 2);
  }
  // The quanta that open a request start in one run of 128 positions. Where it
  // lies is not known; it is the run with the longest pauses, for they hold the sleep.
  let runMs = 0; let runCount = 0; let openMs = 0; let openCount = 0;
  for (let p = 0; p < QUANTUM_FRAMES; p++) { runMs += pause[p]; runCount += count[p]; }
  for (let p = 0; p < size; p++) {
    if (runCount > 0 && (openCount === 0 || runMs / runCount > openMs / openCount)) { openMs = runMs; openCount = runCount; }
    const next = (p + QUANTUM_FRAMES) % size;
    runMs += pause[next] - pause[p]; runCount += count[next] - count[p];
  }
  const inner = quanta - openCount;
  if (inner <= 0) return null;
  const quantumMs = (QUANTUM_FRAMES / to.sampleRate) * 1000;
  return 100 * ((spanMs / quanta + (pauseMs - openMs) / inner) / quantumMs + (to.messageMs - from.messageMs) / elapsedMs);
}

export interface SongLoad {
  /** Whole percent of the sound thread, everything included. May pass 100 when the thread is behind. */
  percent: number;
  /** The worklet processor that costs most, when any costs anything. */
  top: { processor: string; percent: number } | null;
}

export function songLoad(threadPercent: number, rates: number[], names: string[]): SongLoad {
  let topMs = 0; let topIndex = -1;
  rates.forEach((ms, i) => { if (ms > topMs) { topMs = ms; topIndex = i; } });
  return {
    percent: Math.round(threadPercent),
    top: topIndex < 0 ? null : { processor: names[topIndex] ?? 'not named yet', percent: Math.round(topMs / 10) },
  };
}

export function songLoadTone(percent: number): 'normal' | 'warning' | 'error' {
  return percent >= SONG_LOAD_ERROR ? 'error' : percent >= SONG_LOAD_WARNING ? 'warning' : 'normal';
}

/** Tooltip, in plain words. `measurable` false: this output device does not let the load be measured. */
export function songLoadTitle(load: SongLoad | null, measurable = true): string {
  const meaning = 'Share of its time the sound thread is busy, with all instruments, effects, filters and mixers; at 100 % the sound breaks up. '
    + 'Average over three seconds: short peaks can be higher.';
  if (!measurable) return 'Sound load: cannot be measured with this sound output device.';
  if (!load) return `Sound load: being measured. ${meaning}`;
  const top = load.top ? ` Costliest sound engine: ${load.top.processor} (${load.top.percent} %).` : '';
  return `Sound load: ${load.percent} %.${top} ${meaning}`;
}
