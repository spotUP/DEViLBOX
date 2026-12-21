/**
 * WaveformLineCanvas — Shared signed int8 waveform line visualization.
 * Replaces inline copies in SonicArrangerControls and InStereo2Controls.
 */

import React, { useRef, useEffect } from 'react';
import { prepareHiDpiCanvas, useHiDpiCanvas } from '@hooks/useHiDpiCanvas';
import { useThemeRevision } from '@hooks/useThemeRevision';
import { clearPlot, plotGrid, plotInk } from '@components/visualization/plotDisplay';

interface WaveformLineCanvasProps {
  data: number[];
  width: number;
  height: number;
  color: string;
  label?: string;
  /** Max samples to render (default 256) */
  maxSamples?: number;
}

export const WaveformLineCanvas: React.FC<WaveformLineCanvasProps> = ({
  data, width, height, color, label, maxSamples = 256,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useHiDpiCanvas(canvasRef, width, height);
  const themeRevision = useThemeRevision(); // re-draw on a theme or mode switch

  useEffect(() => {
    const cvs = canvasRef.current;
    if (!cvs) return;
    const ctx = prepareHiDpiCanvas(cvs, size);
    if (!ctx) return;

    ctx.clearRect(0, 0, width, height);
    clearPlot(ctx, width, height, 'var(--color-bg-secondary)');

    // centre line
    ctx.strokeStyle = plotGrid('var(--color-border-light)');
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();

    if (data.length === 0) return;

    ctx.strokeStyle = plotInk(color);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const len = Math.min(data.length, maxSamples);
    for (let i = 0; i < len; i++) {
      const x = (i / (len - 1)) * width;
      const y = ((1 - (data[i] + 128) / 255) * (height - 2)) + 1;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    if (label) {
      ctx.fillStyle = plotInk(color);
      ctx.globalAlpha = 0.5;
      ctx.font = '9px monospace';
      ctx.fillText(label, 4, 10);
      ctx.globalAlpha = 1;
    }
  }, [data, width, height, color, label, maxSamples, themeRevision, size]);

  return <canvas ref={canvasRef} style={{ width, height }} className="rounded" />;
};
