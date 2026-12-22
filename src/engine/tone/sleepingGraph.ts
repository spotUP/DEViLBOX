/**
 * An instrument that sounds nothing must do no audio-thread work. Every Tone.Signal is a running ConstantSource, so an
 * idle Tone graph costs as much as a sounding one. A sleeping graph is built on the first note and disposed after the
 * last release plus the longest tail. The instrument keeps its output node, settings and held notes outside the graph.
 */
import type * as Tone from 'tone';

interface SleepingGraphOptions<G> {
  context: Tone.BaseContext;
  /** Builds the graph from the instrument's stored settings. */
  build: () => G;
  /** Seconds the graph can still sound after a release; Infinity keeps it awake until a shorter tail is reported. */
  tail: () => number;
  /** True while a note is held. */
  held: () => boolean;
}

export interface SleepingGraph<G> {
  /** The graph while awake, null while asleep. */
  readonly current: G | null;
  wake(): G;
  /** Sleep once the sound that ends (is released) at context time `end` has rung out. */
  sleepAfter(end: number): void;
  dispose(): void;
}

export function createSleepingGraph<G extends { dispose(): void }>({ context, build, tail, held }: SleepingGraphOptions<G>): SleepingGraph<G> {
  let graph: G | null = null;
  let busyUntil = 0;
  const dispose = () => {
    graph?.dispose();
    graph = null;
  };
  return {
    get current() { return graph; },
    wake: () => (graph ??= build()),
    sleepAfter: (end) => {
      // An offline render (export, Tone.Offline) runs every timer before it renders audio, so sleeping there would dispose the graph before its notes are heard.
      if (context.isOffline) return;
      const until = end + tail();
      busyUntil = busyUntil === Infinity ? until : Math.max(busyUntil, until);
      if (busyUntil === Infinity) return;
      context.setTimeout(() => {
        if (!graph || held() || context.currentTime < busyUntil) return;
        dispose();
      }, Math.max(0, busyUntil - context.currentTime) + 0.05);
    },
    dispose,
  };
}

/** Seconds until the echoes of a feedback delay are 80 dB down; Infinity when they never fade. */
export function echoTailSeconds(delayTime: number, feedback: number): number {
  if (feedback >= 1) return Infinity;
  const repeats = feedback > 0 ? Math.ceil(Math.log(1e-4) / Math.log(feedback)) : 0;
  return delayTime * (repeats + 1);
}
