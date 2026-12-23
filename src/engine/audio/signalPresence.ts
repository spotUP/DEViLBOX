/**
 * Is the app making sound? The main thread's copy of the audio idle state.
 *
 * public/worklets/idle-gate.js registers 'signal-presence', a processor with
 * no outputs that listens to everything the context plays through Tone's
 * destination. It posts { sounding: true } on the first quantum above
 * -80 dBFS and { sounding: false } after ~2 s below it, so effect tails ring
 * out first. Nothing here polls: with the app silent, no message arrives and
 * nothing runs.
 *
 * Until the node exists (audio still locked, or the worklet failed) the app
 * counts as silent only when the context is not running; a failed install
 * leaves it sounding, so every picture keeps drawing as it did before.
 */

import { installIdleGate } from './idleGate';

let sounding = false;
/** True once the presence node listens: only then does a silence report mean silence. */
let watched = false;
const listeners = new Set<() => void>();

function set(next: boolean): void {
  if (next === sounding) return;
  sounding = next;
  for (const fn of listeners) fn();
}

export function isSounding(): boolean {
  return sounding;
}

export function subscribeSounding(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

let installed: Promise<void> | null = null;

/** Listen to `source` (the context's master output). Once per context. */
export function watchSignal(ctx: AudioContext, source: AudioNode): Promise<void> {
  if (installed) return installed;
  installed = installIdleGate(ctx).then(() => {
    const node = new AudioWorkletNode(ctx, 'signal-presence', {
      numberOfInputs: 1,
      numberOfOutputs: 0,
      channelCount: 2,
      channelCountMode: 'explicit',
    });
    node.port.onmessage = (e: MessageEvent<{ sounding: boolean }>) => set(e.data.sounding);
    source.connect(node);
    watched = true;
  }).catch(() => {
    // No sentinel: never report silence, so nothing stops drawing.
    set(true);
  });
  return installed;
}

/**
 * Whether the presence node is listening. Before it is (audio locked, worklet
 * still loading) or after a failed install, silence is unknown: nothing may
 * be cut from the graph on the strength of isSounding() alone.
 */
export function isSignalWatched(): boolean {
  return watched;
}

/** Tests only. */
export function _setSoundingForTest(next: boolean): void {
  set(next);
}

/** Tests only. */
export function _setSignalWatchedForTest(next: boolean): void {
  watched = next;
}

/**
 * A measuring tap - an analyser or meter and the delay that feeds it - joined
 * to the graph only while the app sounds. Chrome pulls every AnalyserNode each
 * quantum, with everything upstream of it, whether anything reads it or not;
 * in a silent app nothing reads it (hooks/useFrameGate.ts) and a disconnected
 * analyser keeps its last, silent, block. Returns the disposer.
 */
export function tapWhileSounding(connect: () => void, disconnect: () => void): () => void {
  let joined = false;
  const sync = () => {
    if (sounding === joined) return;
    joined = sounding;
    try { if (joined) connect(); else disconnect(); } catch { /* node already gone */ }
  };
  sync();
  const unsub = subscribeSounding(sync);
  return () => {
    unsub();
    if (joined) { joined = false; try { disconnect(); } catch { /* already gone */ } }
  };
}

/** A scope tap that nobody has read for this long leaves the graph. */
const TAP_UNREAD_MS = 1_000;

/**
 * `tapWhileSounding` for taps (from, analyser) whose owner knows when they are
 * read: they join on the first `read()` and leave one second after the last one. An effect scope
 * reads every frame while its editor is open, and never otherwise: 20
 * instrument effects held 40 analysers, each an FFT-sized copy per quantum
 * that also kept its effect rendering, for scopes nobody had opened.
 */
export function tapWhileRead(edges: ReadonlyArray<readonly [AudioNode | null, AudioNode]>): { read: () => void; untap: () => void } {
  let leave: Array<() => void> = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastRead = 0;
  const untap = () => { clearTimeout(timer); leave.forEach((l) => l()); leave = []; };
  const check = () => {
    const left = lastRead + TAP_UNREAD_MS - Date.now();
    if (left > 0) timer = setTimeout(check, left); else untap();
  };
  return {
    read: () => {
      lastRead = Date.now();
      if (leave.length) return;
      leave = edges.map(([from, to]) => tapWhileSounding(() => from?.connect(to), () => from?.disconnect(to)));
      timer = setTimeout(check, TAP_UNREAD_MS);
    },
    untap,
  };
}
