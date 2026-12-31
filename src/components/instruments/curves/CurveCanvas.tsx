/**
 * CurveCanvas - draws one CurveDescriptor: grid, filled or stroked series, and the live voice marker.
 * The series are recomputed by the caller as the knobs move; the marker is drawn from an engine subscription
 * without re-rendering React. High-DPI, sized to its container.
 */
import React, { useEffect, useRef, useState } from 'react';
import type { CurveDescriptor, CurveSeries } from '@/types/synthPanel';
import { toPixel, xFraction, xGridValues, type PlotBox } from './curveGeometry';
import { resolveColor, withAlpha } from '@components/ui/controlColor';
import { useThemeRevision } from '@hooks/useThemeRevision';
import { clearPlot, plotDisplay } from '@components/visualization/plotDisplay';

/** Ink on a fixed dark hardware screen, where the app theme does not apply. */
const SCREEN_INK = '#e4e5e8';

const PAD = { padLeft: 4, padRight: 4, padTop: 4, padBottom: 4 };

/** A curve whose axis ranges are fixed numbers for this draw. */
export type ResolvedCurve = Omit<CurveDescriptor, 'xDomain' | 'yDomain'> & {
  xDomain: readonly [number, number];
  yDomain: readonly [number, number];
};

interface CurveCanvasProps {
  curve: ResolvedCurve;
  series: CurveSeries[];
  accent: string;
  /** Text drawn in the top-right corner of the plot. */
  readout?: string;
  /** Reads a layout value (for the marker, which depends on the knobs). */
  get: (key: string) => number;
  /** The edited instrument (for markers that follow one engine voice). */
  instrumentId?: number;
  /** Take the height of the box it is placed in (a flex column) instead of curve.height */
  fill?: boolean;
  /** Drawn on a fixed dark hardware screen: keep the dark wash and light ink in every theme. */
  darkScreen?: boolean;
  /** The label as typed, 9 px, instead of small capitals. */
  plainLabel?: boolean;
}

export const CurveCanvas: React.FC<CurveCanvasProps> = ({ curve, series, accent, readout, get, instrumentId, fill, darkScreen, plainLabel }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const themeRevision = useThemeRevision(); // re-draw on a theme or mode switch
  const hostRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<number | null>(null);
  const getRef = useRef(get);
  getRef.current = get;
  const [width, setWidth] = useState(0);
  const [boxHeight, setBoxHeight] = useState(0);
  const height = fill ? boxHeight : curve.height ?? 72;

  useEffect(() => {
    const host = fill ? boxRef.current : hostRef.current;
    if (!host) return undefined;
    const observer = new ResizeObserver((entries) => {
      setWidth(Math.floor(entries[0].contentRect.width));
      setBoxHeight(Math.floor(entries[0].contentRect.height));
    });
    observer.observe(host);
    return () => observer.disconnect();
  }, [fill]);

  const draw = useRef<() => void>(() => {});
  draw.current = () => {
    const cvs = canvasRef.current;
    const ctx = cvs?.getContext('2d');
    if (!cvs || !ctx || width <= 0 || height <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    cvs.width = width * dpr;
    cvs.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const box: PlotBox = { width, height, ...PAD };
    ctx.clearRect(0, 0, width, height);
    const lcd = darkScreen ? null : plotDisplay(); // a fixed hardware screen keeps its own colours
    const ink = (token: string, alpha: number): string =>
      lcd ? lcd.inks[0] : darkScreen ? withAlpha(SCREEN_INK, alpha) : resolveColor(token);
    if (darkScreen) { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, 0, width, height); }
    else clearPlot(ctx, width, height, 'var(--color-bg)');

    ctx.strokeStyle = lcd ? lcd.grid : ink('var(--color-border)', 0.07);
    ctx.lineWidth = 1;
    for (const gx of xGridValues(curve)) {
      const [px] = toPixel(curve, box, gx, curve.yDomain[0]);
      ctx.beginPath(); ctx.moveTo(px + 0.5, PAD.padTop); ctx.lineTo(px + 0.5, height - PAD.padBottom); ctx.stroke();
    }

    for (const s of series) {
      if (s.points.length < 2) continue;
      const color = lcd ? lcd.inks[series.indexOf(s) % 4] : s.color?.startsWith('var(') ? ink(s.color, 0.4) : resolveColor(s.color ?? accent);
      ctx.beginPath();
      s.points.forEach(([x, y], i) => {
        const [px, py] = toPixel(curve, box, x, y);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      if (s.fill) {
        const last = toPixel(curve, box, s.points[s.points.length - 1][0], curve.yDomain[0]);
        const first = toPixel(curve, box, s.points[0][0], curve.yDomain[0]);
        ctx.lineTo(last[0], last[1]); ctx.lineTo(first[0], first[1]); ctx.closePath();
        ctx.fillStyle = withAlpha(color, 0.2); ctx.fill();
      }
      ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.stroke();
    }

    if (readout) {
      ctx.font = '9px monospace';
      ctx.textAlign = 'right';
      ctx.fillStyle = ink('var(--color-text-secondary)', 0.55);
      ctx.fillText(readout, width - PAD.padRight - 2, PAD.padTop + 9);
    }

    const m = markerRef.current;
    if (m !== null) {
      const px = PAD.padLeft + xFraction(curve, m) * (width - PAD.padLeft - PAD.padRight);
      ctx.strokeStyle = ink('var(--color-text)', 1); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(px + 0.5, PAD.padTop); ctx.lineTo(px + 0.5, height - PAD.padBottom); ctx.stroke();
    }
  };

  useEffect(() => { draw.current(); }, [series, width, height, curve, accent, readout, darkScreen, themeRevision]);

  useEffect(() => {
    if (!curve.marker) return undefined;
    return curve.marker.subscribe((x) => { markerRef.current = x; draw.current(); }, () => getRef.current, instrumentId);
  }, [curve.marker, instrumentId]);

  return (
    <div ref={hostRef} className={fill ? 'w-full h-full min-h-0 flex flex-col' : 'w-full'}>
      {/* on a fixed dark screen the label is screen ink too: muted theme text is dark in a light theme */}
      <div className={`${plainLabel ? 'text-[9px]' : 'text-[8px] uppercase tracking-wider'} mb-1 ${darkScreen ? 'opacity-75' : 'text-text-muted'}`} style={darkScreen ? { color: SCREEN_INK } : undefined}>{curve.label}</div>
      {fill ? (
        <div ref={boxRef} className="flex-1 min-h-0">
          <canvas ref={canvasRef} style={{ width: '100%', height }} className="block rounded" />
        </div>
      ) : (
        <canvas ref={canvasRef} style={{ width: '100%', height }} className="block rounded" />
      )}
    </div>
  );
};
