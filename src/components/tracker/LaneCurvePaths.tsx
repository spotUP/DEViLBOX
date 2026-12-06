/**
 * One automation lane's fill, line and point dots, drawn as a smooth curve
 * through every point (lanePath.ts). When the lane's points change (a dub
 * pass recorded over a looped pattern) the old shape morphs into the new one
 * over MORPH_MS: the tween writes the `d` attribute through refs inside a
 * rAF loop, so React does not re-render per frame, and the loop stops when
 * the morph ends.
 */
import React, { useId, useLayoutEffect, useRef } from 'react';
import type { AutomationCurve } from '@typedefs/automation';
import { laneGridRows, laneSampleRows, lanePathD, makeLaneEvaluator } from '@/lib/automation/lanePath';

const MORPH_MS = 200;

interface LaneCurvePathsProps {
  curve: AutomationCurve;
  patternLength: number;
  rowHeight: number;
  /** Lane width in px; a value maps to x = value * (width - 2) + 1. */
  width: number;
  color: string;
  opacity: number;
}

export const LaneCurvePaths: React.FC<LaneCurvePathsProps> = ({
  curve, patternLength, rowHeight, width, color, opacity,
}) => {
  const fillRef = useRef<SVGPathElement>(null);
  const fillGradientId = useId();
  const lineRef = useRef<SVGPathElement>(null);
  /** Grid values on screen right now, the start of the next morph. */
  const shownRef = useRef<number[] | null>(null);
  const rafRef = useRef(0);

  const { points, mode } = curve;
  const height = patternLength * rowHeight;

  useLayoutEffect(() => {
    const toX = (v: number) => Math.max(0, Math.min(1, v)) * (width - 2) + 1;
    const draw = (rows: readonly number[], values: readonly number[]) => {
      const d = lanePathD(rows, values.map(toX), rowHeight, height);
      fillRef.current?.setAttribute('d', d.fill);
      lineRef.current?.setAttribute('d', d.line);
    };
    const evaluate = makeLaneEvaluator(points, mode);
    const grid = laneGridRows(patternLength);
    const target = grid.map(r => evaluate(r) ?? 0);
    const drawExact = () => {
      const rows = laneSampleRows(points, patternLength, mode);
      draw(rows, rows.map(r => evaluate(r) ?? 0));
      shownRef.current = target;
    };

    cancelAnimationFrame(rafRef.current);
    const from = shownRef.current;
    if (!from || from.length !== target.length) {
      drawExact();
      return;
    }
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / MORPH_MS);
      if (t >= 1) {
        drawExact();
        return;
      }
      const k = 1 - (1 - t) ** 3; // ease-out cubic
      const values = target.map((v, i) => from[i] + (v - from[i]) * k);
      shownRef.current = values;
      draw(grid, values);
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [points, mode, patternLength, rowHeight, width, height]);

  return (
    <svg width={width} height={height}>
      {/* Fill fades from 20% at the lane's right edge to 0 at its left edge. */}
      <defs>
        <linearGradient id={fillGradientId} gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={width} y2={0}>
          <stop offset={0} stopColor={color} stopOpacity={0} />
          <stop offset={1} stopColor={color} stopOpacity={0.2 * opacity} />
        </linearGradient>
      </defs>
      <path ref={fillRef} fill={`url(#${fillGradientId})`} stroke="none" />
      {/* Line and points show only while the pointer is over the lane (the
          caller's wrapper carries `group`); at rest the lane is fill only. */}
      <g className="opacity-0 group-hover:opacity-100">
      <path
        ref={lineRef}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        strokeOpacity={0.8 * opacity}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {opacity === 1 && points.map((point, i) => (
        <circle
          key={i}
          cx={point.value * (width - 2) + 1}
          cy={point.row * rowHeight + rowHeight / 2}
          r={2}
          fill={color}
          fillOpacity={0.8}
        />
      ))}
      </g>
    </svg>
  );
};
