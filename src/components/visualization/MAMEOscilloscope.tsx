/**
 * MAMEOscilloscope - Waveform visualizer for MAME chip synths
 *
 * Subscribes to oscilloscope data from MAMEBaseSynth and renders
 * real-time waveform display with hardware-styled appearance.
 */

import { useEffect, useRef, useState } from 'react';
import { canvasPixelRatio } from '@/lib/canvasPixelRatio';
import { useCanvasPixelRatio } from '@hooks/useCanvasPixelRatio';
import { getToneEngine } from '@engine/ToneEngine';
import { resolveColor } from '@components/ui/controlColor';
import { useThemeRevision } from '@hooks/useThemeRevision';
import { clearPlot, plotGrid, plotInk } from '@components/visualization/plotDisplay';

interface MAMEOscilloscopeProps {
  instrumentId: number;
  width?: number;
  height?: number;
  color?: string;
}

export function MAMEOscilloscope({
  instrumentId,
  width,
  height = 120,
  color,
}: MAMEOscilloscopeProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const animFrameRef = useRef<number>(0);
  const oscDataRef = useRef<Float32Array | null>(null);
  const [isActive, setIsActive] = useState(false);


  useThemeRevision(); // re-read the colours on a theme switch
  // Theme-dependent colors
  const bgColor = resolveColor('var(--color-bg)');
  const gridColor = plotGrid('rgba(100, 100, 120, 0.1)');
  const centerLineColor = plotGrid('rgba(100, 100, 120, 0.2)');
  const waveColor = plotInk(color || ('#00d4aa'));
  const panelBg = 'linear-gradient(180deg, var(--color-bg-tertiary) 0%, var(--color-bg-secondary) 100%)';

  // Refs for values needed inside the animation loop
  const bgColorRef = useRef(bgColor);
  const gridColorRef = useRef(gridColor);
  const centerLineColorRef = useRef(centerLineColor);
  const waveColorRef = useRef(waveColor);
  useEffect(() => { bgColorRef.current = bgColor; }, [bgColor]);
  useEffect(() => { gridColorRef.current = gridColor; }, [gridColor]);
  useEffect(() => { centerLineColorRef.current = centerLineColor; }, [centerLineColor]);
  useEffect(() => { waveColorRef.current = waveColor; }, [waveColor]);

  const pixelRatio = useCanvasPixelRatio(); // re-size on a look switch
  useEffect(() => {
    const engine = getToneEngine();
    const synth = engine.getMAMEChipSynth(instrumentId);

    if (!synth) {
      requestAnimationFrame(() => setIsActive(false));
      return;
    }

    requestAnimationFrame(() => setIsActive(true));

    // Subscribe to oscilloscope data
    const unsubscribe = synth.onOscData((data: Float32Array) => {
      oscDataRef.current = data;
    });

    // Animation loop defined inside effect to avoid self-referencing
    const tick = () => {
      // Perf: no draw work while the tab is hidden; loop stays armed and
      // resumes on the next visible frame.
      if (document.hidden) { animFrameRef.current = requestAnimationFrame(tick); return; }

      const canvas = canvasRef.current;
      if (!canvas) {
        animFrameRef.current = requestAnimationFrame(tick);
        return;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        animFrameRef.current = requestAnimationFrame(tick);
        return;
      }

      const dpr = canvasPixelRatio();
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;

      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        ctx.scale(dpr, dpr);
      }

      clearPlot(ctx, w, h, bgColorRef.current);

      const pad = 4;
      const innerW = w - pad * 2;
      const innerH = h - pad * 2;

      ctx.strokeStyle = gridColorRef.current;
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        const y = pad + (innerH * i) / 4;
        ctx.beginPath();
        ctx.moveTo(pad, y);
        ctx.lineTo(w - pad, y);
        ctx.stroke();
      }
      for (let i = 1; i < 8; i++) {
        const x = pad + (innerW * i) / 8;
        ctx.beginPath();
        ctx.moveTo(x, pad);
        ctx.lineTo(x, h - pad);
        ctx.stroke();
      }

      ctx.strokeStyle = centerLineColorRef.current;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad, h / 2);
      ctx.lineTo(w - pad, h / 2);
      ctx.stroke();

      const data = oscDataRef.current;
      const wc = waveColorRef.current;
      if (data && data.length > 0) {
        ctx.strokeStyle = wc;
        ctx.lineWidth = 1.5;
        ctx.beginPath();

        const samples = data.length;
        const step = innerW / samples;

        for (let i = 0; i < samples; i++) {
          const x = pad + i * step;
          const sample = Math.max(-1, Math.min(1, data[i]));
          const y = pad + innerH / 2 - sample * (innerH / 2 - 4);

          if (i === 0) {
            ctx.moveTo(x, y);
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();

        ctx.strokeStyle = wc;
        ctx.globalAlpha = 0.3;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.globalAlpha = 1;
      } else {
        ctx.strokeStyle = wc;
        ctx.globalAlpha = 0.3;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pad, h / 2);
        ctx.lineTo(w - pad, h / 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      animFrameRef.current = requestAnimationFrame(tick);
    };

    animFrameRef.current = requestAnimationFrame(tick);

    return () => {
      unsubscribe();
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [instrumentId, pixelRatio]);

  if (!isActive) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      className="rounded-lg overflow-hidden"
      style={{
        background: panelBg,
        border: '1px solid rgba(255, 255, 255, 0.08)',
        width: width || '100%',
      }}
    >
      <div className="px-2 py-1 flex items-center justify-between border-b"
        style={{ borderColor: 'rgba(255, 255, 255, 0.05)'}}>
        <span className="text-[10px] font-mono uppercase tracking-wider"
          style={{ color: 'var(--color-text-muted)'}}>
          Oscilloscope
        </span>
      </div>
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height }}
        className="block"
      />
    </div>
  );
}
