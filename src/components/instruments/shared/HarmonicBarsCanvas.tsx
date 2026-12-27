/**
 * HarmonicBarsCanvas — Shared interactive harmonic bar chart visualization.
 * Replaces inline copies in CMIControls and HarmonicSynthControls.
 */

import React, { useRef, useEffect, useCallback } from 'react';
import { useHiDpiCanvas, prepareHiDpiCanvas } from '@/hooks/useHiDpiCanvas';
import { useThemeRevision } from '@hooks/useThemeRevision';
import { clearPlot, plotGrid, plotInk } from '@components/visualization/plotDisplay';

interface HarmonicBarsCanvasProps {
  /** Harmonic amplitude values, 0-1 normalized */
  harmonics: number[];
  /** Number of harmonics to display */
  count: number;
  /** Canvas width in pixels */
  width: number;
  /** Canvas height in pixels */
  height: number;
  /** Bar fill color */
  barColor: string;
  /** Bar highlight color (top of bar or gradient start) */
  highlightColor: string;
  /** Background color */
  backgroundColor?: string;
  /** Grid line color */
  gridColor?: string;
  /** Border color (set to 'none' to disable) */
  borderColor?: string;
  /** Use gradient fill instead of solid + bright top (default false) */
  gradient?: boolean;
  /** Show harmonic number labels at bottom (default false) */
  showLabels?: boolean;
  /** Label color */
  labelColor?: string;
  /** Fluid CSS width (100%) instead of the fixed width; the backing store is dpr-scaled either way (default false) */
  hiDpi?: boolean;
  /** Called with normalized (0-1) coordinates when drag starts */
  onDragStart?: (nx: number, ny: number) => void;
  /** Called with normalized (0-1) coordinates during drag */
  onDrag?: (nx: number, ny: number) => void;
  /** Called when drag ends */
  onDragEnd?: () => void;
}

export const HarmonicBarsCanvas: React.FC<HarmonicBarsCanvasProps> = ({
  harmonics, count, width, height,
  barColor, highlightColor,
  backgroundColor = 'var(--color-bg-secondary)',
  gridColor = 'var(--color-border)',
  borderColor,
  gradient = false,
  showLabels = false,
  labelColor = 'var(--color-text-muted)',
  hiDpi = false,
  onDragStart, onDrag, onDragEnd,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const themeRevision = useThemeRevision(); // re-draw on a theme or mode switch
  const dragging = useRef(false);
  // Backing store always matches CSS size * dpr; hiDpi only picks a fluid (100%) CSS width.
  const size = useHiDpiCanvas(canvasRef, width, height);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = prepareHiDpiCanvas(canvas, size);
    if (!ctx) return;
    const { width: w, height: h } = size;

    // Background
    clearPlot(ctx, w, h, backgroundColor);

    // Grid
    ctx.strokeStyle = plotGrid(gridColor);
    ctx.lineWidth = 0.5;
    for (let i = 1; i < 4; i++) {
      const y = (h / 4) * i;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    // Bars
    const barW = w / count;
    const gap = gradient ? Math.max(1, barW * 0.1) : 0;

    for (let i = 0; i < count; i++) {
      const amp = Math.max(0, Math.min(1, harmonics[i] || 0));
      if (amp <= 0.001) continue;
      const barH = amp * h;
      const x = i * barW + (gradient ? gap / 2 : 1);
      const y = h - barH;
      const bw = gradient ? barW - gap : barW - 2;

      if (gradient) {
        const grad = ctx.createLinearGradient(x, y, x, h);
        grad.addColorStop(0, plotInk(highlightColor));
        grad.addColorStop(1, plotInk(barColor));
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, bw, barH);
      } else {
        ctx.fillStyle = plotInk(barColor);
        ctx.fillRect(x, y, bw, barH);
        // Bright top
        ctx.fillStyle = plotInk(highlightColor);
        ctx.fillRect(x, y, bw, 2);
      }

      // Labels
      if (showLabels && ((i + 1) % 4 === 1 || i === 0)) {
        ctx.fillStyle = plotInk(labelColor);
        ctx.font = '9px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(String(i + 1), x + bw / 2, h - 3);
      }
    }

    // Border
    if (borderColor && borderColor !== 'none') {
      ctx.strokeStyle = plotGrid(borderColor);
      ctx.lineWidth = 1;
      ctx.strokeRect(0, 0, w, h);
    }
  }, [harmonics, count, width, height, barColor, highlightColor, backgroundColor, gridColor, borderColor, gradient, showLabels, labelColor, themeRevision, size]);

  const getCoords = useCallback((e: React.MouseEvent) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      nx: (e.clientX - rect.left) / rect.width,
      ny: (e.clientY - rect.top) / rect.height,
    };
  }, []);

  const hasInteraction = !!(onDragStart || onDrag || onDragEnd);

  return (
    <canvas
      ref={canvasRef}
      style={{
        cursor: hasInteraction ? 'crosshair' : undefined,
        touchAction: 'none',
        borderRadius: 4,
        width: hiDpi ? '100%' : width,
        maxWidth: '100%',
        height,
      }}
      onPointerDown={hasInteraction ? (e) => {
        dragging.current = true;
        const c = getCoords(e);
        onDragStart?.(c.nx, c.ny);
      } : undefined}
      onPointerMove={hasInteraction ? (e) => {
        if (dragging.current) {
          const c = getCoords(e);
          onDrag?.(c.nx, c.ny);
        }
      } : undefined}
      onPointerUp={hasInteraction ? () => { dragging.current = false; onDragEnd?.(); } : undefined}
      onMouseLeave={hasInteraction ? () => { dragging.current = false; onDragEnd?.(); } : undefined}
    />
  );
};
