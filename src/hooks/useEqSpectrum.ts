/**
 * The live spectrum behind an equaliser curve: a grey fill for the signal after
 * the equaliser, a thin line for the signal before it. The curve component
 * owns the canvas; this hook owns the taps and asks for a redraw per frame.
 */

import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { withAlpha } from '@components/ui/controlColor';
import { SPECTRUM_POINTS, tapEq, type EqTap } from '@engine/audio/eqSpectrumTap';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useFrameGate } from './useFrameGate';
import { useVisualizationAnimation } from './useVisualizationAnimation';

/** Paints into the plot rectangle, whose x axis runs 20 Hz to 20 kHz (log). */
export type PaintSpectrum = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => void;

export function useEqSpectrum(
  /** The equaliser's live nodes; asked every frame, because a chain rebuild replaces them. */
  getNodes: () => readonly object[],
  drawRef: RefObject<(() => void) | null>,
): PaintSpectrum {
  const wanted = useSettingsStore((s) => s.eqSpectrum);
  const live = useFrameGate() && wanted;
  const liveRef = useRef(false);
  const tapRef = useRef<{ nodes: readonly object[]; tap: EqTap | null } | null>(null);
  const audibleRef = useRef(false);
  const levelsRef = useRef<{ pre: Float32Array; post: Float32Array } | null>(null);

  useEffect(() => {
    if (!live) return;
    const release = () => {
      tapRef.current?.tap?.release();
      tapRef.current = null;
      audibleRef.current = false;
    };
    // The frame loop stops in a hidden tab; the first frame after it taps again.
    const onVisibility = () => { if (document.hidden) release(); };
    liveRef.current = true;
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      liveRef.current = false;
      document.removeEventListener('visibilitychange', onVisibility);
      release();
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the latest draw is the one wanted
      drawRef.current?.();
    };
  }, [live, drawRef]);

  useVisualizationAnimation({
    enabled: wanted,
    onFrame: () => {
      // The loop draws one last frame as it falls asleep: that one must not tap.
      if (!liveRef.current) return false;
      const nodes = getNodes();
      const held = tapRef.current;
      if (!held || held.nodes.length !== nodes.length || nodes.some((n, i) => n !== held.nodes[i])) {
        held?.tap?.release();
        tapRef.current = { nodes, tap: tapEq(nodes) };
      }
      const levels = (levelsRef.current ??= {
        pre: new Float32Array(SPECTRUM_POINTS), post: new Float32Array(SPECTRUM_POINTS),
      });
      const wasAudible = audibleRef.current;
      audibleRef.current = tapRef.current?.tap?.read(levels.pre, levels.post) ?? false;
      if (audibleRef.current || wasAudible) drawRef.current?.();
      return audibleRef.current;
    },
  });

  return useCallback((ctx, x, y, w, h) => {
    const levels = levelsRef.current;
    if (!audibleRef.current || !levels) return;
    const trace = (values: Float32Array) => {
      for (let i = 0; i < SPECTRUM_POINTS; i++) {
        ctx.lineTo(x + (i / (SPECTRUM_POINTS - 1)) * w, y + h * (1 - values[i]));
      }
    };
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    trace(levels.post);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    ctx.fillStyle = withAlpha('var(--color-text-muted)', 0.3);
    ctx.fill();

    ctx.beginPath();
    trace(levels.pre);
    ctx.strokeStyle = withAlpha('var(--color-text-secondary)', 0.7);
    ctx.lineWidth = 1;
    ctx.stroke();
  }, []);
}
