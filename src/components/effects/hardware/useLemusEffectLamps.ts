/**
 * useLemusEffectLamps.ts - the lamps of a running lemus effect, one entry of lamp bits or brightnesses per running copy (an effect on an
 * instrument has one copy per playing instance). Empty while no copy runs. What the bits mean is in lemusEffects.ts.
 */
import { useEffect, useState } from 'react';
import { LemusEffect } from '@engine/lemus/LemusEffect';
import { getToneEngine } from '@engine/ToneEngine';

/** A chain rebuild replaces the nodes, so look for them for as long as the panel is open (as Fil4EqEditor does). */
const LOOK_MS = 250;

type Watch<T> = (node: LemusEffect, watcher: (now: T) => void) => () => void;

/** What each running copy reports; `watch` and `dark` stand outside the component, so they never change. */
function useRunningCopies<T>(effectId: string, watch: Watch<T>, dark: T): readonly T[] {
  const [lamps, setLamps] = useState<readonly T[]>([]);
  useEffect(() => {
    let nodes: LemusEffect[] = [];
    let stops: Array<() => void> = [];
    const bind = () => {
      let live: LemusEffect[];
      // No engine without an audio context (tests, audio not yet unlocked): then nothing runs.
      try { live = getToneEngine().getEffectNodes(effectId).filter((n): n is LemusEffect => n instanceof LemusEffect); } catch { return; }
      if (live.length === nodes.length && live.every((n, i) => n === nodes[i])) return;
      stops.forEach((stop) => stop());
      nodes = live;
      const reported = live.map(() => dark);
      stops = live.map((node, i) => watch(node, (now) => { reported[i] = now; setLamps([...reported]); }));
      if (live.length === 0) setLamps([]);
    };
    bind();
    const timer = setInterval(bind, LOOK_MS);
    return () => { clearInterval(timer); stops.forEach((stop) => stop()); };
  }, [effectId, watch, dark]);
  return lamps;
}

const watchLamps: Watch<number> = (node, watcher) => node.watchLamps(watcher);
export const useLemusEffectLamps = (effectId: string): readonly number[] => useRunningCopies(effectId, watchLamps, 0);

const NO_LEVELS: readonly number[] = [];
const watchLevels: Watch<readonly number[]> = (node, watcher) => node.watchLevels(watcher);
/** The brightness of each lamp of a machine that reports brightnesses. With several copies running: the brightest. */
export function useLemusEffectLevels(effectId: string): readonly number[] {
  const copies = useRunningCopies(effectId, watchLevels, NO_LEVELS);
  return copies.length < 2 ? copies[0] ?? NO_LEVELS : copies[0].map((v, i) => Math.max(v, ...copies.slice(1).map((c) => c[i] ?? 0)));
}
