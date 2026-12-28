/**
 * useLemusEffectLamps.ts - the lamps of a running lemus effect, one entry of lamp bits per running copy (an effect on an
 * instrument has one copy per playing instance). Empty while no copy runs. What the bits mean is in lemusEffects.ts.
 */
import { useEffect, useState } from 'react';
import { LemusEffect } from '@engine/lemus/LemusEffect';
import { getToneEngine } from '@engine/ToneEngine';

/** A chain rebuild replaces the nodes, so look for them for as long as the panel is open (as Fil4EqEditor does). */
const LOOK_MS = 250;

export function useLemusEffectLamps(effectId: string): readonly number[] {
  const [lamps, setLamps] = useState<readonly number[]>([]);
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
      const bits = live.map(() => 0);
      stops = live.map((node, i) => node.watchLamps((now) => { bits[i] = now; setLamps([...bits]); }));
      if (live.length === 0) setLamps([]);
    };
    bind();
    const timer = setInterval(bind, LOOK_MS);
    return () => { clearInterval(timer); stops.forEach((stop) => stop()); };
  }, [effectId]);
  return lamps;
}
