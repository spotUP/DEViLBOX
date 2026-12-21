/**
 * ChannelOscilloscope - Hardware-styled per-channel oscilloscope visualizer
 *
 * Renders real-time waveform data from Furnace chip dispatch oscilloscope buffers.
 * Styled after the JC303 panel with dark metallic gradients and theme-aware colors.
 *
 * Layout: Grid of per-channel Canvas oscilloscope windows with channel labels.
 */

import { useThemeRevision } from '@hooks/useThemeRevision';
import { useRef, useCallback, useMemo } from 'react';
import { canvasPixelRatio } from '@/lib/canvasPixelRatio';
import { useOscilloscopeStore, liveScopeFrame } from '@stores/useOscilloscopeStore';
import { useVisualizationAnimation } from '@hooks/useVisualizationAnimation';
import { useTransportStore } from '@stores';
import { resolveColor } from '@components/ui/controlColor';
import { clearPlot, plotGrid, plotInk } from '@components/visualization/plotDisplay';

/** Channel colors by type */
const CHANNEL_COLORS: Record<string, string> = {
  PU1: '#00ffcc',   // Cyan-green (pulse)
  PU2: '#00ccff',   // Cyan-blue (pulse)
  WAV: '#44ff88',   // Green (wave)
  NOI: '#ff44aa',   // Magenta (noise)
  TRI: '#88ff44',   // Lime (triangle)
  DPCM: '#ffaa44',  // Orange (sample)
  SQ1: '#00ffcc',   // Cyan-green (square)
  SQ2: '#00ccff',   // Cyan-blue (square)
  A: '#00ffcc',
  B: '#00ccff',
  C: '#44ff88',
};

const DEFAULT_COLOR = '#00d4aa';

/** Convert hex color to rgba string */
function hexToRgba(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

interface ChannelOscilloscopeProps {
  /** Channel names (e.g., ['PU1', 'PU2', 'WAV', 'NOI']) */
  channelNames?: string[];
  /** Width of the component */
  width?: number;
  /** Height of the component */
  height?: number;
}

export function ChannelOscilloscope({
  channelNames = [],
  width,
  height = 180,
}: ChannelOscilloscopeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRefs = useRef<(HTMLCanvasElement | null)[]>([]);

  const { numChannels, isActive } = useOscilloscopeStore();
  const isPlaying = useTransportStore((s) => s.isPlaying);

  useThemeRevision(); // re-read the colours on a theme switch
  // Theme-dependent colors
  const bgColor = resolveColor('var(--color-bg)');
  const gridColor = plotGrid('rgba(100, 100, 120, 0.1)');
  const centerLineColor = plotGrid('rgba(100, 100, 120, 0.2)');
  const labelColor = 'var(--color-text-muted)';
  const panelBg = 'linear-gradient(180deg, var(--color-bg-tertiary) 0%, var(--color-bg-secondary) 100%)';

  const effectiveChannels = numChannels || channelNames.length || 4;
  const names = useMemo(
    () => channelNames.length > 0 ? channelNames : Array.from({ length: effectiveChannels }, (_, i) => `CH${i + 1}`),
    [channelNames, effectiveChannels]
  );

  const drawChannel = useCallback((
    canvas: HTMLCanvasElement,
    data: Int16Array | null,
    channelName: string,
  ) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = canvasPixelRatio();
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;

    // Resize canvas for crisp display
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.scale(dpr, dpr);
    }

    // Clear
    clearPlot(ctx, w, h, bgColor);

    const pad = 4;
    const graphW = w - pad * 2;
    const graphH = h - pad * 2;

    // Grid lines
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 0.5;
    const gridLines = 4;
    for (let i = 1; i < gridLines; i++) {
      const y = pad + (graphH / gridLines) * i;
      ctx.beginPath();
      ctx.moveTo(pad, y);
      ctx.lineTo(pad + graphW, y);
      ctx.stroke();
    }
    for (let i = 1; i < gridLines; i++) {
      const x = pad + (graphW / gridLines) * i;
      ctx.beginPath();
      ctx.moveTo(x, pad);
      ctx.lineTo(x, pad + graphH);
      ctx.stroke();
    }

    // Center line
    ctx.strokeStyle = centerLineColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad, pad + graphH / 2);
    ctx.lineTo(pad + graphW, pad + graphH / 2);
    ctx.stroke();

    // Draw waveform
    if (data && data.length > 0) {
      const color = CHANNEL_COLORS[channelName] || DEFAULT_COLOR;

      ctx.strokeStyle = plotInk(color);
      ctx.lineWidth = 1.5;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      ctx.beginPath();
      const samplesPerPixel = data.length / graphW;

      for (let px = 0; px < graphW; px++) {
        const sampleIndex = Math.floor(px * samplesPerPixel);
        const val = data[sampleIndex] / 32768.0; // Normalize to -1..1
        const y = pad + graphH / 2 - val * (graphH / 2) * 0.9;

        if (px === 0) {
          ctx.moveTo(pad + px, y);
        } else {
          ctx.lineTo(pad + px, y);
        }
      }
      ctx.stroke();

      // Subtle glow effect
      ctx.strokeStyle = hexToRgba(plotInk(color), 0.2);
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  }, [bgColor, gridColor, centerLineColor]);

  // Animation loop (shared hook — cancels rAF fully when playback stops)
  const onFrame = useCallback((_timestamp: number): boolean => {
    const data = liveScopeFrame() ?? [];

    for (let i = 0; i < canvasRefs.current.length; i++) {
      const canvas = canvasRefs.current[i];
      if (!canvas) continue;
      const name = names[i] || `CH${i + 1}`;
      drawChannel(canvas, data[i] || null, name);
    }

    return data.length > 0;
  }, [drawChannel, names]);

  useVisualizationAnimation({ onFrame, enabled: isPlaying, fps: 60 });

  // Calculate grid layout
  const cols = effectiveChannels <= 2 ? effectiveChannels : effectiveChannels <= 4 ? 2 : 3;
  const rows = Math.ceil(effectiveChannels / cols);
  const scopeHeight = Math.max(60, (height - 40) / rows - 20);

  return (
    <div
      ref={containerRef}
      className="rounded-md overflow-hidden border border-dark-border"
      style={{
        background: panelBg,
        width: width || '100%',
        boxShadow: '0 8px 24px rgba(0,0,0,0.4), inset 0 1px 0 rgba(255,255,255,0.05)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-3 py-1.5"
        style={{
          borderBottom: '1px solid rgba(0,0,0,0.4)',
          boxShadow: '0 1px 0 rgba(255,255,255,0.03)',
        }}
      >
        <div className="flex items-center gap-2">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path
              d="M1 6 L3 6 L4 2 L5 10 L6 4 L7 8 L8 6 L11 6"
              stroke={labelColor}
              strokeWidth="1.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </svg>
          <span
            className="text-[9px] font-bold uppercase tracking-wider"
            style={{ color: labelColor }}
          >
            Channel Oscilloscope
          </span>
        </div>
        {isActive && (
          <span
            className="text-[8px] uppercase tracking-wider opacity-50"
            style={{ color: labelColor }}
          >
            {effectiveChannels}ch
          </span>
        )}
      </div>

      {/* Oscilloscope grid */}
      <div
        className="p-2"
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${cols}, 1fr)`,
          gap: '6px',
        }}
      >
        {Array.from({ length: effectiveChannels }, (_, i) => (
          <div key={i} className="flex flex-col items-center">
            <div
              className="w-full rounded-sm overflow-hidden"
              style={{
                border: `1px solid ${'rgba(255,255,255,0.06)'}`,
                boxShadow: `inset 0 0 8px rgba(0,0,0,0.5), 0 0 1px ${'rgba(255,255,255,0.02)'}`,
              }}
            >
              <canvas
                ref={(el) => { canvasRefs.current[i] = el; }}
                style={{
                  width: '100%',
                  height: scopeHeight,
                  display: 'block',
                }}
              />
            </div>
            <span
              className="text-[8px] font-bold uppercase tracking-wider mt-1"
              style={{
                color: CHANNEL_COLORS[names[i]] || DEFAULT_COLOR,
                opacity: 0.7,
              }}
            >
              {names[i]}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
