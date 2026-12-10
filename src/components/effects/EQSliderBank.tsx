/**
 * EQSliderBank — a row of EQSliders you can draw over: press on any slider and
 * sweep, every slider the pointer crosses jumps to the pointer height.
 * Writes are batched to one flush per animation frame.
 */

import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { EQSlider } from './EQSlider';
import { eqYToValue, sweepBands, type DrawPoint } from './eqDraw';

export interface EQSliderBankBand {
  key: string;
  value: number;
  label?: string;
  color?: string;
}

export interface EQSliderBankProps {
  bands: EQSliderBankBand[];
  min: number;
  max: number;
  onChange: (key: string, value: number) => void;
  height?: number;
  width?: number | string;
  className?: string;
}

interface Track { center: number; top: number; height: number }

export const EQSliderBank: React.FC<EQSliderBankProps> = ({
  bands, min, max, onChange, height, width, className,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const bandsRef = useRef(bands);
  const onChangeRef = useRef(onChange);
  const rangeRef = useRef({ min, max });
  // Layout effect: synced before paint, so no frame sees stale values.
  useLayoutEffect(() => {
    bandsRef.current = bands;
    onChangeRef.current = onChange;
    rangeRef.current = { min, max };
  });

  const gestureRef = useRef<{ pointerId: number; tracks: Track[]; last: DrawPoint } | null>(null);
  const pendingRef = useRef(new Map<string, number>());
  const rafRef = useRef<number | null>(null);

  const flush = useCallback(() => {
    rafRef.current = null;
    const pending = pendingRef.current;
    pendingRef.current = new Map();
    pending.forEach((v, k) => onChangeRef.current(k, v));
  }, []);

  useEffect(() => () => { if (rafRef.current !== null) cancelAnimationFrame(rafRef.current); }, []);

  const drawTo = useCallback((to: DrawPoint) => {
    const g = gestureRef.current;
    if (!g) return;
    const { min: lo, max: hi } = rangeRef.current;
    for (const [i, y] of sweepBands(g.tracks.map(t => t.center), g.last, to)) {
      const band = bandsRef.current[i];
      if (band) pendingRef.current.set(band.key, eqYToValue(y - g.tracks[i].top, g.tracks[i].height, lo, hi));
    }
    g.last = to;
    if (rafRef.current === null) rafRef.current = requestAnimationFrame(flush);
  }, [flush]);

  // Capture phase: the bank owns the gesture, so a plain click on one slider still sets it.
  // Any press in the bank starts it (gaps between sliders included): the nearest band takes the pointer.
  const handlePointerDownCapture = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const root = rootRef.current;
    if (!root) return;
    const tracks = Array.from(root.querySelectorAll<HTMLElement>('[data-eq-track]')).map((el) => {
      const r = el.getBoundingClientRect();
      return { center: r.left + r.width / 2, top: r.top, height: r.height };
    });
    // Labels above/below the tracks stay inert: only presses level with the tracks draw.
    const t0 = tracks[0];
    if (!t0 || e.clientY < t0.top || e.clientY > t0.top + t0.height) return;
    e.preventDefault();
    e.stopPropagation();
    root.setPointerCapture(e.pointerId);
    const p = { x: e.clientX, y: e.clientY };
    gestureRef.current = { pointerId: e.pointerId, tracks, last: p };
    drawTo(p);
  }, [drawTo]);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (gestureRef.current?.pointerId !== e.pointerId) return;
    drawTo({ x: e.clientX, y: e.clientY });
  }, [drawTo]);

  const handlePointerEnd = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (gestureRef.current?.pointerId !== e.pointerId) return;
    gestureRef.current = null;
    if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); flush(); }
  }, [flush]);

  return (
    <div
      ref={rootRef}
      // Side padding: a press just left of the first or right of the last slider still starts a draw
      className={`px-3 ${className ?? ''}`}
      onPointerDownCapture={handlePointerDownCapture}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
    >
      {bands.map((b) => (
        <EQSlider key={b.key} value={b.value} min={min} max={max}
          onChange={(v) => onChange(b.key, v)}
          label={b.label} color={b.color} height={height} width={width} />
      ))}
    </div>
  );
};
