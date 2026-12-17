/**
 * ChannelLevelsCompact - Compact horizontal channel level meters for toolbar
 * Shows per-channel audio levels in a minimal horizontal format
 */

import React, { useEffect, useRef } from 'react';
import { canvasPixelRatio } from '@/lib/canvasPixelRatio';
import { useCanvasPixelRatio } from '@hooks/useCanvasPixelRatio';
import { resolveColor } from '@components/ui/controlColor';
import { useTrackerStore, useTransportStore, useSettingsStore } from '@stores';
import { getToneEngine } from '@engine/ToneEngine';
import { useShallow } from 'zustand/react/shallow';
import { liveScopeFrame } from '@stores/useOscilloscopeStore';
import { channelMeterTarget } from '@components/tracker/waveformVuLevel';

interface ChannelLevelsCompactProps {
  height?: number;
  width?: number | 'auto';
}

const DECAY_RATE = 0.88;
const TARGET_FPS = 30;
export const FRAME_INTERVAL = 1000 / TARGET_FPS;

export const ChannelLevelsCompact: React.FC<ChannelLevelsCompactProps> = ({
  height = 100,
  width = 'auto',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number | null>(null);
  const levelStatesRef = useRef<number[]>([]);
  const peakHoldsRef = useRef<{ level: number; frames: number }[]>([]);
  const lastGensRef = useRef<number[]>([]);
  const prevSourceRef = useRef<number[]>([]);
  // PERF: Cache gradient to avoid createLinearGradient every frame
  const gradientCacheRef = useRef<{ gradient: CanvasGradient; width: number } | null>(null);
  // PERF: Cache container width — reading clientWidth forces layout reflow (~0.5-2ms)
  const cachedWidthRef = useRef(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    cachedWidthRef.current = container.clientWidth;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        cachedWidthRef.current = entry.contentRect.width;
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const { patterns, currentPatternIndex } = useTrackerStore(
    useShallow((state) => ({
      patterns: state.patterns,
      currentPatternIndex: state.currentPatternIndex,
    }))
  );
  const isPlaying = useTransportStore((state) => state.isPlaying);

  const pattern = patterns[currentPatternIndex];
  const numChannels = pattern?.channels.length || 4;

  // Initialize states
  useEffect(() => {
    levelStatesRef.current = new Array(numChannels).fill(0);
    peakHoldsRef.current = new Array(numChannels).fill(null).map(() => ({ level: 0, frames: 0 }));
  }, [numChannels]);

  // Refs for values needed inside the animation loop
  const numChannelsRef = useRef(numChannels);
  const heightRef = useRef(height);
  useEffect(() => { numChannelsRef.current = numChannels; }, [numChannels]);
  useEffect(() => { heightRef.current = height; }, [height]);

  // Start/stop animation - loop defined inside effect to avoid self-referencing
  const pixelRatio = useCanvasPixelRatio(); // re-size on a look switch
  useEffect(() => {
    if (!isPlaying) {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
        animationRef.current = null;
      }
      // Draw static state
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (canvas && container) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = canvasPixelRatio();
          const actualWidth = cachedWidthRef.current || container.clientWidth;
          canvas.width = actualWidth * dpr;
          canvas.height = height * dpr;
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

          const bgColor = resolveColor('var(--color-bg)');
          ctx.fillStyle = bgColor;
          ctx.fillRect(0, 0, actualWidth, height);

          const barHeight = Math.max(6, (height - 24 - (numChannels - 1) * 3) / numChannels);
          const barMaxWidth = actualWidth - 40;
          const startY = 12;

          for (let i = 0; i < numChannels; i++) {
            const y = startY + i * (barHeight + 3);
            ctx.fillStyle = resolveColor('var(--color-text-muted)');
            ctx.font = '9px monospace';
            ctx.textAlign = 'left';
            ctx.fillText(`${i + 1}`, 4, y + barHeight - 1);
            ctx.fillStyle = resolveColor('var(--color-bg-tertiary)');
            ctx.fillRect(20, y, barMaxWidth, barHeight);
          }

          ctx.fillStyle = resolveColor('var(--color-text-muted)');
          ctx.font = '10px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('Channel Levels', actualWidth / 2, height - 3);
        }
      }
      // Reset levels
      levelStatesRef.current = new Array(numChannels).fill(0);
      peakHoldsRef.current = new Array(numChannels).fill(null).map(() => ({ level: 0, frames: 0 }));
      return;
    }

    const tick = () => {
      // Perf: no draw work while the tab is hidden; loop stays armed and
      // resumes on the next visible frame.
      if (document.hidden) { animationRef.current = requestAnimationFrame(tick); return; }

      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) {
        animationRef.current = requestAnimationFrame(tick);
        return;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        animationRef.current = requestAnimationFrame(tick);
        return;
      }

      const nc = numChannelsRef.current;
      const h = heightRef.current;

      const dpr = canvasPixelRatio();
      const actualWidth = cachedWidthRef.current || 200;
      if (canvas.width !== Math.ceil(actualWidth * dpr) || canvas.height !== Math.ceil(h * dpr)) {
        canvas.width = Math.ceil(actualWidth * dpr);
        canvas.height = Math.ceil(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const engine = getToneEngine();
      const isRealtime = useSettingsStore.getState().vuMeterMode === 'realtime';
      const triggerLevels = engine.getChannelTriggerLevels(nc);
      const triggerGens = engine.getChannelTriggerGenerations(nc);
      const realtimeLevels = isRealtime ? engine.getChannelLevels(nc) : null;
      const engineLevels = engine.getEngineChannelLevels(nc);
      const oscChannelData = liveScopeFrame();

      // Grow lastGens if needed
      if (lastGensRef.current.length < nc) {
        const old = lastGensRef.current;
        lastGensRef.current = new Array(nc).fill(0);
        for (let j = 0; j < old.length; j++) lastGensRef.current[j] = old[j];
      }

      // Update levels with smoothing
      for (let i = 0; i < nc; i++) {
        const isNewTrigger = triggerGens[i] !== lastGensRef.current[i];
        if (isNewTrigger) lastGensRef.current[i] = triggerGens[i];
        const { target: trigger, source } = channelMeterTarget({
          mode: isRealtime ? 'realtime' : 'trigger',
          trigger: isNewTrigger ? (triggerLevels[i] || 0) : null,
          realtimeLevel: isRealtime && realtimeLevels ? (realtimeLevels[i] || 0) : 0,
          engineLevel: engineLevels ? (engineLevels[i] || 0) : null,
          waveform: oscChannelData ? oscChannelData[i] : null,
          fullScale: 32768,
          prevSource: prevSourceRef.current[i] || 0,
        });
        prevSourceRef.current[i] = source;
        const current = levelStatesRef.current[i] || 0;

        if (trigger > current) {
          levelStatesRef.current[i] = current + (trigger - current) * 0.7;
        } else {
          levelStatesRef.current[i] = current * DECAY_RATE;
          if (levelStatesRef.current[i] < 0.01) levelStatesRef.current[i] = 0;
        }

        // Peak hold
        const peak = peakHoldsRef.current[i];
        if (levelStatesRef.current[i] >= peak.level) {
          peak.level = levelStatesRef.current[i];
          peak.frames = 30;
        } else if (peak.frames > 0) {
          peak.frames--;
        } else {
          peak.level *= 0.95;
          if (peak.level < 0.01) peak.level = 0;
        }
      }

      // Draw
      const bgColor = resolveColor('var(--color-bg)');
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, actualWidth, h);

      const barHeight = Math.max(6, (h - 24 - (nc - 1) * 3) / nc);
      const barMaxWidth = actualWidth - 40;
      const startY = 12;

      // PERF: Reuse cached gradient — only recreate when width or theme changes
      const gc = gradientCacheRef.current;
      let barGradient: CanvasGradient;
      if (gc && gc.width === barMaxWidth) {
        barGradient = gc.gradient;
      } else {
        barGradient = ctx.createLinearGradient(20, 0, 20 + barMaxWidth, 0);
        barGradient.addColorStop(0, 'rgba(0, 180, 140, 0.8)');
        barGradient.addColorStop(0.7, 'rgba(0, 212, 170, 1)');
        barGradient.addColorStop(1, 'rgba(255, 80, 80, 1)');
        gradientCacheRef.current = { gradient: barGradient, width: barMaxWidth };
      }

      const labelColor = resolveColor('var(--color-text-muted)');
      const bgBarColor = resolveColor('var(--color-bg-tertiary)');
      const peakColor = resolveColor('var(--color-error)');

      ctx.font = '9px monospace';
      ctx.textAlign = 'left';

      for (let i = 0; i < nc; i++) {
        const y = startY + i * (barHeight + 3);
        const level = levelStatesRef.current[i];
        const peak = peakHoldsRef.current[i];
        const barWidth = level * barMaxWidth;
        const peakX = 20 + peak.level * barMaxWidth;

        ctx.fillStyle = labelColor;
        ctx.fillText(`${i + 1}`, 4, y + barHeight - 1);

        ctx.fillStyle = bgBarColor;
        ctx.fillRect(20, y, barMaxWidth, barHeight);

        if (barWidth > 0) {
          ctx.fillStyle = barGradient;
          ctx.fillRect(20, y, barWidth, barHeight);
        }

        if (peak.level > 0.02) {
          ctx.fillStyle = peakColor;
          ctx.fillRect(peakX - 1, y, 2, barHeight);
        }
      }

      ctx.fillStyle = resolveColor('var(--color-text-muted)');
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Channel Levels', actualWidth / 2, h - 3);

      animationRef.current = requestAnimationFrame(tick);
    };

    animationRef.current = requestAnimationFrame(tick);

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
        animationRef.current = null;
      }
    };
  }, [isPlaying, numChannels, height, pixelRatio]);

  return (
    <div ref={containerRef} className={width === 'auto' ? 'w-full' : ''}>
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height: `${height}px` }}
      />
    </div>
  );
};
