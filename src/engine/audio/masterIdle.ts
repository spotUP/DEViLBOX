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
 * minute (MASTER_IDLE_MS). Below -80 dBFS that long, the cut cannot click, and
 * the frozen graph holds a silent state, so plugging it back cannot click either.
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

export interface IdleUnplugOptions {
  plug: () => void;
  unplug: () => void;
  /** Something that must keep the output in (a playing transport, ...). */
  isBusy?: () => boolean;
  /** How long silence must last, after a wake or a sound. */
  recheckMs?: number;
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
  /** Unplug now if nothing keeps the output in. Called at the end of a window. */
  recheck(): void;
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
  const now = opts.now ?? (() => Date.now());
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
    awakeUntil = now() + recheckMs;
    arm(recheckMs);
  };

  function recheck(): void {
    if (disposed || !plugged) return;
    if (!signal.isWatched() || signal.isSounding()) return;
    if (awakeUntil > now()) return;
    if (opts.isBusy?.()) return;
    try { opts.unplug(); } catch { /* node gone */ }
    plugged = false;
  }

  function wake(): void {
    if (disposed) return;
    if (!plugged) {
      try { opts.plug(); } catch { /* node gone */ }
      plugged = true;
    }
    startWindow();
  }

  const unsub = signal.subscribe(() => { if (plugged && !signal.isSounding()) startWindow(); });
  // An app that never sounds never sends a silence report: check once the
  // first window has passed.
  startWindow();

  return {
    wake,
    recheck,
    get pluggedIn() { return plugged; },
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
export function wakeOnActions(target: object, wake: () => void, isIntent: (name: string) => boolean): void {
  const proto = Object.getPrototypeOf(target) as Record<string, unknown>;
  for (const name of Object.getOwnPropertyNames(proto)) {
    if (name === 'constructor' || name.startsWith('_') || !isIntent(name)) continue;
    const desc = Object.getOwnPropertyDescriptor(proto, name);
    if (!desc || typeof desc.value !== 'function') continue;
    const action = desc.value as (...a: unknown[]) => unknown;
    Object.defineProperty(target, name, {
      configurable: true, writable: true,
      value: function (this: unknown, ...args: unknown[]) { wake(); return action.apply(this, args); },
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

/** Keep the master in while `on` (the playing transport, a synth that plays by itself: pass the synth); recheck after release. */
export function holdMasterAwake(key: string | object, on: boolean): void {
  if (on) {
    holds.add(key);
    master?.wake();
  } else if (holds.delete(key)) {
    master?.wake(); // tails: unplug only after the window, and only in silence
  }
}

/** Unplug now if a whole window passed in silence and nothing holds the master (what the window's timer does). */
export function recheckMasterIdle(): void {
  master?.recheck();
}

/** Whether the master reaches the destination right now (tests, MCP). */
export function isMasterPluggedIn(): boolean {
  return master?.pluggedIn ?? true;
}
