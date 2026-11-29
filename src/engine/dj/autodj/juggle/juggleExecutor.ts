/**
 * Juggle executor (juggling plan sections 2, 6, 21, 22, 32-34, 46): places a
 * pattern on an absolute master beat and fires each action when the shared
 * musical clock (the deck position mapped through its beat grid) reaches it.
 * A timer only samples the clock and guards against runaway; the execution
 * point is the beat. Every action goes through one sink - the same DJ
 * actions the DJ view's buttons use. The safety governor runs per action:
 * no-silence, crossfader validity, cut frequency, contradictory actions,
 * conflicting loops, runaway FX, stuck patterns.
 */
import { realTimers, type ExecutorTimers } from '../transitionExecutor';
import type { DJJuggleAction, DJJugglePattern, JuggleCutTiming, JuggleEventKind } from './juggleTypes';
import { phaseUnverified } from './phaseVerification';
import { JUGGLE_CUT_SWEEP_MS } from './crossfaderSweep';

/** The one musical clock: fractional master beats and the current beat period. */
export interface JuggleClock {
  beatNow(): number;
  beatSec(): number;
}

/** `playing`: the deck runs and could sound; `audible`: it sounds now (playing and the crossfader lets it through). */
export interface SinkState { playing: { A: boolean; B: boolean }; audible: { A: boolean; B: boolean }; crossfader: number; loops: { A: boolean; B: boolean } }

/** Where actions land: the real one binds to DJActions / DjFxActions. */
export interface JuggleActionSink {
  /** `targetBeat`: the beat a planned action is meant to land on (a crossfader move fires early and is scheduled there). */
  apply(action: DJJuggleAction, info: { beatSec: number; beatNow: number; patternBeat: number; targetBeat?: number }): void;
  state(): SinkState;
  /** Undo what the pattern changed that outlives its actions (filter moves): called once on every exit path. */
  restore?(): void;
  /** The heard bar-phase error of a deck against the other deck, seconds (null: no grid to measure on). */
  phaseError?(deck: 'A' | 'B'): number | null;
}

export interface JuggleEvent {
  kind: JuggleEventKind;
  beat: number;
  reason: string;
  action?: DJJuggleAction;
  pattern?: string;
}

export interface JuggleTraceEntry {
  action: DJJuggleAction;
  scheduledBeat: number;
  firedBeat: number | null;
  status: 'executed' | 'blocked' | 'skipped';
  reason?: string;
}

export interface JuggleExecutionResult {
  completed: boolean;
  aborted: boolean;
  /**
   * The pattern ended before its target deck was ever heard: refused before it started, or aborted
   * before the first cut onto that deck. Nothing was traded; the caller resolves without it.
   */
  refused?: boolean;
  reason: string;
  trace: JuggleTraceEntry[];
  fallbacks: number;
  events: JuggleEvent[];
  endBeat: number;
}

export interface JuggleExecutionOptions {
  clock: JuggleClock;
  sink: JuggleActionSink;
  timers?: ExecutorTimers;
  tickMs?: number;
  onEvent?: (e: JuggleEvent) => void;
  /** Extra abort check per tick: a reason aborts gracefully. */
  abortCheck?: () => string | null;
  /** Max crossfader cuts per beat before the governor blocks (transformer uses 2). */
  maxCutsPerBeat?: number;
  /** How late (beats) an action may fire before it is skipped as stale. */
  staleBeats?: number;
  /**
   * How early (ms) a crossfader action fires before its beat (AUTO-DJ-CROSSFADER-LATE): the sink schedules
   * the sweep on the audio clock with its midpoint on info.targetBeat, so it must fire before the sweep
   * starts (half a sweep ahead) even when the tick samples the clock up to tickMs late. Seeks and FX fire
   * on the beat; queue order is kept.
   */
  cutLeadMs?: number;
}

export interface JuggleExecution {
  pattern: DJJugglePattern;
  startBeat: number;
  endBeat: number;
  done: Promise<JuggleExecutionResult>;
  trace: JuggleTraceEntry[];
  /** Graceful: discard the rest, release to the primary. */
  abort(reason: string): void;
  /** Hard: stop the ticker, no further action (emergency path handles the decks). */
  cancel(reason: string): void;
  active(): boolean;
  /** The pattern's clock now: the master beat, continuous across the pattern's own seeks of the master. */
  beatNow(): number;
  nextActions(count: number): Array<{ deck: string; type: DJJuggleAction['type']; beat: number }>;
}

/**
 * The live cut lead: half a sweep (the scheduled sweep starts that far before its beat) plus a whole
 * 15 ms tick (the most the tick samples the clock late) plus 10 ms for a busy main thread. The cut is
 * then scheduled on the audio clock, so the lead sets only how much slack there is, not when it is heard.
 * The deck position and the mixer schedule share the Tone.now() timeline, so the lookAhead cancels.
 */
export const JUGGLE_CUT_LEAD_MS = JUGGLE_CUT_SWEEP_MS / 2 + 15 + 10;

const CUT_TYPES = new Set<DJJuggleAction['type']>(['CutIn', 'CutOut', 'HoldDeck', 'ReleaseDeck']);

/** The crossfader moves of a finished trace, planned against fired (beats from `startBeat`, error in ms). */
export function cutTimings(trace: readonly JuggleTraceEntry[], startBeat: number, beatSec: number): JuggleCutTiming[] {
  return trace.filter((t) => CUT_TYPES.has(t.action.type)).map((t) => ({
    type: t.action.type as JuggleCutTiming['type'],
    deck: t.action.deck,
    plannedBeat: t.scheduledBeat - startBeat,
    executedBeat: t.firedBeat === null ? null : t.firedBeat - startBeat,
    errorMs: t.firedBeat === null ? null : Math.round((t.firedBeat - t.scheduledBeat) * beatSec * 1000 * 10) / 10,
    status: t.status,
    ...(t.reason ? { reason: t.reason } : {}),
  }));
}
const SEEK_TYPES = new Set<DJJuggleAction['type']>(['JumpToBar', 'JumpToBeat', 'TriggerCue']);
const FX_TYPES = new Set<DJJuggleAction['type']>(['EchoThrow', 'ReverbThrow', 'FilterIn', 'FilterOut']);

export function executeJuggle(pattern: DJJugglePattern, startBeat: number, opts: JuggleExecutionOptions): JuggleExecution {
  const timers = opts.timers ?? realTimers;
  const tickMs = opts.tickMs ?? 15;
  const staleBeats = opts.staleBeats ?? 1;
  const maxCuts = opts.maxCutsPerBeat ?? 4;
  const cutLeadSec = Math.max(0, opts.cutLeadMs ?? 0) / 1000;
  /** The beat an action fires at: a crossfader move its lead early, everything else on its beat. */
  const fireAt = (q: { action: DJJuggleAction; at: number }): number => (CUT_TYPES.has(q.action.type) ? q.at - cutLeadSec / Math.max(1e-6, opts.clock.beatSec()) : q.at);
  const events: JuggleEvent[] = [];
  const trace: JuggleTraceEntry[] = [];
  const beatsPerBar = Math.max(1, Math.round(pattern.actions.reduce((m, a) => Math.max(m, a.executeAtBeat), 0) / Math.max(1, pattern.durationBars)));
  const endBeat = startBeat + pattern.durationBars * beatsPerBar;
  const queue = pattern.actions
    .map((action, index) => ({ action, index, at: startBeat + action.executeAtBeat }))
    .sort((a, b) => a.at - b.at || a.index - b.index);
  let cursor = 0;
  let fallbacks = 0;
  let finished = false;
  let aborted = false;
  let interval: unknown = null;
  let watchdog: unknown = null;
  // A pattern may seek the clock's own deck (a call jumps the master to its call material). The clock is
  // that deck's position on its grid, so the seek would move the pattern's timeline with it: every later
  // action lands early or is skipped as stale (live 2026-10-12: a call jump of +16 beats skipped the
  // response). The beats the pattern's seeks moved the clock are added back: the timeline stays the time played.
  let seekOffset = 0;
  const beatNow = (): number => opts.clock.beatNow() + seekOffset;
  const cutsInBeat = new Map<number, number>();
  const fxInBar = new Map<number, number>();
  let resolve!: (r: JuggleExecutionResult) => void;
  const done = new Promise<JuggleExecutionResult>((r) => { resolve = r; });

  const emit = (kind: JuggleEventKind, reason: string, action?: DJJuggleAction): void => {
    const e: JuggleEvent = { kind, beat: beatNow(), reason, action, pattern: pattern.id };
    events.push(e);
    opts.onEvent?.(e);
  };

  const primary = pattern.sourceDeck === 'B' ? 'B' : 'A';
  const other = primary === 'A' ? 'B' : 'A';

  /** Section 32: the governor's reasons to block an action, or null. */
  const govern = (action: DJJuggleAction, now: number): string | null => {
    // Section 16: an action that needs two decks in phase (a double's layer) is skipped when they are not.
    if (action.verifyPhaseOf) {
      const off = phaseUnverified(opts.sink, action.verifyPhaseOf);
      if (off) return `phase not verified (${off}): skipped, what plays holds`;
    }
    const st = opts.sink.state();
    if (CUT_TYPES.has(action.type)) {
      const key = Math.floor(now);
      const n = (cutsInBeat.get(key) ?? 0) + 1;
      if (n > maxCuts) return `excessive cut frequency (${n} in one beat)`;
      cutsInBeat.set(key, n);
    }
    // DJ-F: a cue jump of a heard deck is a skip in the track (and a platter jump); only a silent deck is re-cued.
    if (SEEK_TYPES.has(action.type) && action.deck !== 'BOTH' && st.audible[action.deck]) return `deck ${action.deck} is heard: a seek would skip, what plays holds`;
    if (action.type === 'CutOut') {
      const target = action.deck === 'A' ? 'B' : 'A';
      if (action.deck !== 'BOTH' && !st.playing[target]) return 'would silence both decks';
    }
    if ((action.type === 'CutIn' || action.type === 'ReleaseDeck') && action.deck !== 'BOTH' && !st.playing[action.deck]) {
      // Cutting to a deck that cannot sound: block, hold what plays.
      return `deck ${action.deck} is not audible`;
    }
    if (action.type === 'StartLoop' || action.type === 'LoopResize') {
      if (action.deck !== 'BOTH' && action.type === 'StartLoop' && st.loops[action.deck]) return 'conflicting loop already active';
    }
    if (FX_TYPES.has(action.type)) {
      const bar = Math.floor(now / beatsPerBar);
      const n = (fxInBar.get(bar) ?? 0) + 1;
      if (n > 3) return 'runaway FX (more than 3 in a bar)';
      fxInBar.set(bar, n);
    }
    return null;
  };

  const noSilenceGuard = (now: number): void => {
    const st = opts.sink.state();
    if (st.audible.A || st.audible.B) return;
    fallbacks++;
    const safe = st.crossfader <= 0.5 ? 'A' : 'B';
    opts.sink.apply({ type: 'CutIn', deck: safe, executeAtBeat: now - startBeat, reason: 'no-silence invariant: force the safe deck' }, { beatSec: opts.clock.beatSec(), beatNow: now, patternBeat: now - startBeat });
    emit('juggleFallback', `both decks silent at beat ${now.toFixed(2)}: forced deck ${safe}`);
  };

  const finish = (completed: boolean, reason: string): void => {
    if (finished) return;
    finished = true;
    if (interval !== null) timers.clearInterval(interval);
    try { opts.sink.restore?.(); } catch { /* a restore failure must not block the exit */ }
    if (watchdog !== null) timers.clearTimeout(watchdog);
    for (; cursor < queue.length; cursor++) trace.push({ action: queue[cursor].action, scheduledBeat: queue[cursor].at, firedBeat: null, status: 'skipped', reason });
    emit(completed ? 'juggleCompleted' : 'juggleAborted', reason);
    resolve({ completed, aborted, reason, trace, fallbacks, events, endBeat });
  };

  const release = (reason: string): void => {
    const now = beatNow();
    const info = { beatSec: opts.clock.beatSec(), beatNow: now, patternBeat: now - startBeat };
    const st = opts.sink.state();
    const to = st.playing[primary] ? primary : st.playing[other] ? other : primary;
    opts.sink.apply({ type: 'ReleaseDeck', deck: to, executeAtBeat: now - startBeat, reason: `${reason}: release to deck ${to}` }, info);
    opts.sink.apply({ type: 'ResetDeck', deck: to === 'A' ? 'B' : 'A', executeAtBeat: now - startBeat, reason: `${reason}: reset the other deck` }, info);
  };

  const tick = (): void => {
    if (finished) return;
    const now = beatNow();
    const abortReason = opts.abortCheck?.();
    if (abortReason) { aborted = true; release(abortReason); finish(false, abortReason); return; }
    while (cursor < queue.length && fireAt(queue[cursor]) <= now) {
      const { action, at } = queue[cursor];
      cursor++;
      const info = { beatSec: opts.clock.beatSec(), beatNow: now, patternBeat: now - startBeat, targetBeat: at };
      if (now - at > staleBeats) { trace.push({ action, scheduledBeat: at, firedBeat: null, status: 'skipped', reason: 'stale' }); emit('juggleActionBlocked', 'stale action skipped', action); continue; }
      const blocked = govern(action, Math.max(now, at));
      if (blocked) { trace.push({ action, scheduledBeat: at, firedBeat: null, status: 'blocked', reason: blocked }); emit('juggleActionBlocked', blocked, action); continue; }
      const seeks = action.type === 'JumpToBar';
      const before = seeks ? opts.clock.beatNow() : 0;
      try { opts.sink.apply(action, info); if (seeks) seekOffset += before - opts.clock.beatNow(); } catch (err) { trace.push({ action, scheduledBeat: at, firedBeat: now, status: 'blocked', reason: `sink error: ${err instanceof Error ? err.message : String(err)}` }); emit('juggleActionBlocked', 'sink error', action); continue; }
      trace.push({ action, scheduledBeat: at, firedBeat: now, status: 'executed' });
      emit('juggleActionExecuted', action.reason ?? action.type, action);
      noSilenceGuard(now);
    }
    if (cursor >= queue.length && now >= endBeat) finish(true, 'pattern complete');
  };

  for (const q of queue) emit('juggleActionScheduled', `${q.action.type} ${q.action.deck} at beat ${q.at.toFixed(2)}`, q.action);
  emit('juggleStarted', `${pattern.type} (${pattern.sequence}) from beat ${startBeat.toFixed(2)}`);
  interval = timers.setInterval(tick, tickMs);
  // Section 32: never an infinite pattern - the watchdog is the only ms timer and it only cleans up.
  const budgetMs = ((endBeat - beatNow()) * opts.clock.beatSec() * 1000) * 1.5 + 4000;
  watchdog = timers.setTimeout(() => { if (!finished) { aborted = true; release('watchdog'); finish(false, 'watchdog: pattern overran'); } }, Math.max(1000, budgetMs));
  tick();

  return {
    pattern, startBeat, endBeat, done, trace,
    abort(reason) { if (finished) return; aborted = true; release(reason); finish(false, reason); },
    cancel(reason) { if (finished) return; aborted = true; finish(false, reason); },
    active: () => !finished,
    beatNow,
    nextActions: (count) => queue.slice(cursor, cursor + count).map((q) => ({ deck: q.action.deck, type: q.action.type, beat: q.at })),
  };
}
