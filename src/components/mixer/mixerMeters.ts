/** The level meters of the mixer, and two small things its desktop panel and the phone held sideways share. */
import { useEffect } from 'react';
import { getToneEngine } from '@engine/ToneEngine';

/** Which level a meter shows: a channel number, a group id or the master. */
export type MeterSource = { kind: 'channel'; index: number } | { kind: 'group'; id: number } | { kind: 'master' };
export type MeterRegistry = Map<HTMLDivElement, MeterSource>;

export const SELECT_CLASS = 'w-full h-6 bg-dark-bgTertiary text-text-primary text-[11px] border border-dark-borderLight rounded hover:bg-dark-bgHover';
export const percent = (v: number) => `${Math.round(v * 100)}%`;

/** One frame loop for every meter; writes the DOM, never React state. */
export function useMeterLoop(meters: MeterRegistry, channelCount: number): void {
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      try {
        const engine = getToneEngine();
        const levels = engine.getChannelLevels(channelCount);
        for (const [el, src] of meters) {
          const level = src.kind === 'channel' ? levels[src.index] : src.kind === 'group' ? engine.mixerGroupLevel(src.id) : engine.getMasterLevel();
          el.style.transform = `scaleY(${Math.min(1, Math.max(0, level || 0))})`;
        }
      } catch { /* the engine is not started yet */ }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [meters, channelCount]);
}
