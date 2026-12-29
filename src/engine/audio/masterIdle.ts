/**
 * The master output leaves the graph while the app is silent, and comes back
 * on the first intent to make sound.
 *
 * Chrome processes every node a path to the destination pulls, every quantum,
 * whether it carries sound or not: with nothing playing, the tracker graph
 * behind the master (instrument chains, master effects, the dub insert, the
 * limiter) still cost ~28 % of the audio thread (measured 2026-10-13).
 * ctx.suspend() is excluded (resume adds device-start latency), so the master
 * edge to the destination is cut instead once the app has been silent for a
 * minute (MASTER_IDLE_MS), or, after a Stop, for MASTER_REST_MS: until the last
 * echo has faded (owner, 2026-12-29). Below -80 dBFS that long, the cut cannot
 * click, and the frozen graph holds a silent state, so plugging it back cannot
 * click either.
 *
 * An unplugged master cannot make the sound that would wake the signal gate,
 * so the wake comes from intent: wakeMaster() plugs it back synchronously,
 * before the caller starts the note, the song or the move, so the first
 * quantum it renders reaches the speakers. The intents pass here:
 *   - every ToneEngine action that can make sound (trigger*, start, play*,
 *     update*, apply*, set*, syncResume on every key press, ...: see
 *     masterActionIsIntent), wrapped once in the ToneEngine constructor;
 *   - the transport, held awake while it plays (holdMasterAwake);
 *   - drum pads, the dub siren, dub moves, the jingle, a knob grabbed.
 *
 * The signal-presence tap listens on Tone's destination OUTPUT, which the
 * context destination always pulls; the cut is on the master's edge INTO the
 * destination, so the tap keeps running and keeps hearing everything else
 * (DJ mixer, previews) while the master is out.
 */

import { isSignalWatched, isSounding, subscribeSounding } from './signalPresence';

/** Past the signal gate's ~2 s hangover: a DJ deck's wake that made no sound unplugs again. */
export const IDLE_RECHECK_MS = 2500;

/**
 * Silence this long is an idle app; anything shorter may be a rest. The cut also stops the instruments (nothing pulls
 * them), so one that plays by itself - a firmware's sequencer, a plugin, a held arpeggio - could never play its next
 * hit, and third-party firmwares and plugins do not say whether they run.
 * shortcut: a rest over a minute still goes quiet; an instrument that needs it calls holdMasterAwake while it plays.
 */
export const MASTER_IDLE_MS = 60_000;

/**
 * After a Stop (the last hold released) the song's effects ring out and the master leaves once its output, behind
 * the master effects, has stayed silent this long. Owner, 2026-12-29: "Until it is silent", where the first 60 s
 * after Stop cost 45 to 49 % of the sound thread in "Duty Cycle".
 *
 * Silence is the signal gate's report: under -80 dBFS for about 2 s (signalPresence.ts). This hold comes on top, so
 * the cut falls about 12 s after the last sample over -80 dBFS: an echo may pause up to that long between two
 * repeats that are still heard, and each repeat starts the hold again. Feedback that never falls is never cut.
 * Only a Stop uses it: a key, a panel that plays by itself or a new Play puts the minute back (wake), so a rest
 * in a firmware's own sequence is not taken for the end.
 */
export const MASTER_REST_MS = 10_000;

export interface IdleUnplugOptions {
  plug: () => void;
  unplug: () => void;
  /** Something that must keep the output in (a playing transport, ...). */
  isBusy?: () => boolean;
  /** How long silence must last, after a wake or a sound. */
  recheckMs?: number;
  /** How long silence must last after rest() (a Stop). Defaults to recheckMs: no shorter window. */
  restMs?: number;
  /** Injected for tests; defaults to signalPresence. */
  signal?: {
    isSounding: () => boolean;
    isWatched: () => boolean;
    subscribe: (fn: () => void) => () => void;
  };
  now?: () => number;
}

export interface IdleUnplug {
  /** Plug back in (synchronously) and stay in for at least the recheck window. */
  wake(): void;
  /**
   * The playing has stopped: from now on silence needs to last only `restMs`, until the next wake(). Does not plug
   * back in, and does not cut by itself: the tails ring out first.
   */
  rest(): void;
  /**
   * A change that makes no sound by itself (a setting, a rebuild): plug back in, and stay in for the window in
   * force, the short one after a Stop. Unlike wake() it does not put the long window back.
   */
  touch(): void;
  /** Unplug now if nothing keeps the output in. Called at the end of a window. */
  recheck(): void;
  /** The silence that is needed right now, ms (tests). */
  readonly windowMs: number;
  readonly pluggedIn: boolean;
  dispose(): void;
}

/**
 * The state machine: starts plugged, unplugs once a full window after the last
 * sound or wake passed in silence, unless busy; plugs on wake().
 */
export function createIdleUnplug(opts: IdleUnplugOptions): IdleUnplug {
  const signal = opts.signal ?? { isSounding, isWatched: isSignalWatched, subscribe: subscribeSounding };
  const recheckMs = opts.recheckMs ?? MASTER_IDLE_MS;
  const restMs = opts.restMs ?? recheckMs;
  const now = opts.now ?? (() => Date.now());
  /** The window in force: recheckMs, or restMs between a rest() and the next wake(). */
  let windowMs = recheckMs;
  let plugged = true;
  let disposed = false;
  let awakeUntil = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const arm = (ms: number) => {
    if (timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      const left = awakeUntil - now();
      if (left > 0) arm(left);
      else recheck();
    }, ms);
  };

  const startWindow = () => {
    awakeUntil = now() + windowMs;
    arm(windowMs);
  };

  function recheck(): void {
    if (disposed || !plugged) return;
    if (!signal.isWatched() || signal.isSounding()) return;
    if (awakeUntil > now()) return;
    if (opts.isBusy?.()) return;
    try { opts.unplug(); } catch { /* node gone */ }
    plugged = false;
  }

  const plugIn = () => {
    if (plugged) return;
    try { opts.plug(); } catch { /* node gone */ }
    plugged = true;
  };

  function wake(): void {
    if (disposed) return;
    plugIn();
    windowMs = recheckMs;
    startWindow();
  }

  function touch(): void {
    if (disposed) return;
    plugIn();
    startWindow();
  }

  function rest(): void {
    if (disposed || !plugged) return;
    windowMs = restMs;
    // The timer may stand at the end of a long window: this one ends sooner.
    if (timer !== null) { clearTimeout(timer); timer = null; }
    startWindow();
  }

  const unsub = signal.subscribe(() => { if (plugged && !signal.isSounding()) startWindow(); });
  // An app that never sounds never sends a silence report: check once the
  // first window has passed.
  startWindow();

  return {
    wake,
    rest,
    touch,
    recheck,
    get pluggedIn() { return plugged; },
    get windowMs() { return windowMs; },
    dispose() {
      disposed = true;
      unsub();
      if (timer !== null) clearTimeout(timer);
      timer = null;
      if (!plugged) { try { opts.plug(); } catch { /* node gone */ } plugged = true; }
    },
  };
}

/**
 * Route the named actions of `target` through `wake()` first. Wraps the
 * prototype's methods as own properties, so a method added later is covered
 * by the same rule. Shared by DeckEngine (every action but reads) and
 * ToneEngine (masterActionIsIntent).
 */
export function wakeOnActions(target: object, wake: (name: string) => void, isIntent: (name: string) => boolean): void {
  const proto = Object.getPrototypeOf(target) as Record<string, unknown>;
  for (const name of Object.getOwnPropertyNames(proto)) {
    if (name === 'constructor' || name.startsWith('_') || !isIntent(name)) continue;
    const desc = Object.getOwnPropertyDescriptor(proto, name);
    if (!desc || typeof desc.value !== 'function') continue;
    const action = desc.value as (...a: unknown[]) => unknown;
    Object.defineProperty(target, name, {
      configurable: true, writable: true,
      value: function (this: unknown, ...args: unknown[]) { wake(name); return action.apply(this, args); },
    });
  }
}

/**
 * ToneEngine actions that can start sound or change what sounds. Reads,
 * teardown, releases and meter wiring stay out, so a per-frame reader can
 * never hold the master in.
 */
export function masterActionIsIntent(name: string): boolean {
  return /^(trigger|start|play|preview|audition|syncResume$|update|apply|set|rebuild|throw|schedule|bake|ensure|connectNativeSynth$|routeNativeEngineOutput$|rerouteNativeEngine$|restoreNativeEngineRouting$)/.test(name);
}

/**
 * The intents that start sound (a note, a preview, playback, a scheduled or thrown sound). The others of
 * masterActionIsIntent change what sounds: they need the master in, but after a Stop they do not bring the
 * minute back (touchMaster), or a setting written right after Stop would keep the effects running for it.
 */
export function masterActionStartsSound(name: string): boolean {
  return /^(trigger|start|play|preview|audition|syncResume$|throw|schedule|bake)/.test(name);
}

/** The wake for a ToneEngine action, by its name. */
export function wakeMasterForAction(name: string): void {
  if (masterActionStartsSound(name)) wakeMaster(); else touchMaster();
}

// ── The app's master ────────────────────────────────────────────────────────

let master: IdleUnplug | null = null;
const holds = new Set<string | object>();

interface Follower { plug: () => void; unplug: () => void }
/** Other edges into the destination that leave and come back with the master. */
const followers = new Set<Follower>();

/** ToneEngine registers its master edge once. */
export function installMasterIdleUnplug(plug: () => void, unplug: () => void, isBusy: () => boolean): IdleUnplug {
  master?.dispose();
  master = createIdleUnplug({
    plug: () => {
      plug();
      for (const f of followers) { try { f.plug(); } catch { /* node gone */ } }
    },
    unplug: () => {
      unplug();
      for (const f of followers) { try { f.unplug(); } catch { /* node gone */ } }
    },
    isBusy: () => holds.size > 0 || isBusy(),
    restMs: MASTER_REST_MS,
  });
  return master;
}

/**
 * An edge that the master's idle cut also cuts and wakeMaster() also restores:
 * an edge into the destination (worklet keepalives), or the edge into a tap
 * that Chrome renders by itself (see tapWhileMasterIn). Joins now if the
 * master is in. Returns the disposer, which leaves the edge cut.
 */
export function followMasterPlug(plug: () => void, unplug: () => void): () => void {
  const f: Follower = { plug, unplug };
  followers.add(f);
  if (isMasterPluggedIn()) { try { plug(); } catch { /* node gone */ } }
  return () => {
    if (followers.delete(f) && isMasterPluggedIn()) { try { unplug(); } catch { /* already gone */ } }
  };
}

interface Tappable { connect(to: never): unknown; disconnect(to: never): unknown }

/**
 * Feed a tap that has no way out (a scope, a meter, a worklet that only
 * listens) from `from`, for as long as the master is in.
 *
 * Chrome renders two kinds of node by themselves, with everything upstream
 * of them, whether or not the output hears it: an AnalyserNode whose output
 * is not connected, and an AudioWorkletNode none of whose outputs is
 * connected (AnalyserHandler / AudioWorkletHandler::UpdatePullStatusIfNeeded
 * in Chrome's source, read 2026-12-29). A worklet whose output is connected,
 * to anything, is not pulled that way. With the master out, the 16 channel
 * scopes and the group meter of "Duty Cycle" kept 1352 of its 1900 nodes
 * rendering (counted with Chrome's rule on the real engine in Node,
 * idleSongGraph.test.ts). The tap is not in the signal path, so the cut and
 * the join are silent; a cut tap shows silence, which is what it measured.
 * Returns the disposer, which leaves the edge cut.
 */
export function tapWhileMasterIn<T extends Tappable>(from: T, tap: Parameters<T['connect']>[0]): () => void {
  return followMasterPlug(
    () => { from.connect(tap as never); },
    () => { from.disconnect(tap as never); },
  );
}

/** Plug the master back in before making sound. Cheap; call it on every intent. */
export function wakeMaster(): void {
  master?.wake();
}

/** Plug the master back in for a change that makes no sound by itself; after a Stop it keeps the short window. */
export function touchMaster(): void {
  master?.touch();
}

/**
 * Keep the master in while `on` (the playing transport, a synth that plays by itself: pass the synth, live input
 * through the master effects). The release of the last hold is a Stop: the tails ring out, and the master leaves
 * once the output has been silent for MASTER_REST_MS.
 */
export function holdMasterAwake(key: string | object, on: boolean): void {
  if (on) {
    holds.add(key);
    master?.wake();
  } else if (holds.delete(key)) {
    if (holds.size === 0) master?.rest();
    else master?.touch();
  }
}

/** Unplug now if a whole window passed in silence and nothing holds the master (what the window's timer does). */
export function recheckMasterIdle(): void {
  master?.recheck();
}

/** The silence the master needs right now before it leaves, ms: MASTER_REST_MS after a Stop, else MASTER_IDLE_MS (tests, MCP). */
export function masterIdleWindowMs(): number {
  return master?.windowMs ?? MASTER_IDLE_MS;
}

/** Whether the master reaches the destination right now (tests, MCP). */
export function isMasterPluggedIn(): boolean {
  return master?.pluggedIn ?? true;
}
