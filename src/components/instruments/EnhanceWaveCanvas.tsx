/**
 * Whole-sample waveform for the Amiga Sound Enhancer card's Enhance All progress (no Sample Editor there):
 * the shared drawSampleWaveform, with the processed part recoloured left to right. The Sample Editor draws
 * the same progress in its own waveform.
 */
import React, { useEffect, useRef } from 'react';
import { drawSampleWaveform } from '../../utils/audio/drawSampleWaveform';

export interface EnhanceWaveCanvasProps {
  buffer: AudioBuffer | null;
  /** 0-1 of the sample processed so far. */
  progress?: number;
  className?: string;
}

export const EnhanceWaveCanvas: React.FC<EnhanceWaveCanvasProps> = ({ buffer, progress, className }) => {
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
        audioBuffer: buffer, progress,
        viewStart: 0, viewEnd: 1, selectionStart: -1, selectionEnd: -1,
        loopEnabled: false, loopStart: 0, loopEnd: 1, loopType: 'off', playbackPosition: 0, activeDrag: null,
      });
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [buffer, progress]);
  return <canvas ref={ref} className={className ?? 'w-full h-[100px]'} />;
};
