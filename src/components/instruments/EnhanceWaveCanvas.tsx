/**
 * Whole-sample waveform for the enhancer (Sample Enhancer panel, Amiga Sound Enhancer card): the shared
 * drawSampleWaveform, with the work in progress coloured left to right and the original stacked above
 * the result once there is one.
 */
import React, { useEffect, useRef } from 'react';
import { drawSampleWaveform } from '../../utils/audio/drawSampleWaveform';

export interface EnhanceWaveCanvasProps {
  buffer: AudioBuffer | null;
  /** The original, drawn above `buffer`. */
  compare?: AudioBuffer | null;
  /** 0-1 of the sample processed so far. */
  progress?: number;
  className?: string;
}

export const EnhanceWaveCanvas: React.FC<EnhanceWaveCanvasProps> = ({ buffer, compare, progress, className }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const ctx = canvas.getContext('2d');
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!ctx || !w || !h) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.scale(dpr, dpr);
      drawSampleWaveform(ctx, w, h, {
        audioBuffer: buffer, compareBuffer: compare, progress,
        viewStart: 0, viewEnd: 1, selectionStart: -1, selectionEnd: -1,
        loopEnabled: false, loopStart: 0, loopEnd: 1, loopType: 'off', playbackPosition: 0, activeDrag: null,
      });
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [buffer, compare, progress]);
  return <canvas ref={ref} className={className ?? 'w-full h-[100px]'} />;
};
