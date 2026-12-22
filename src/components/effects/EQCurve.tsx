/**
 * EQCurve — Frequency response curve visualization for EQ effects.
 *
 * Computes and renders the combined magnitude response of multiple biquad
 * filter bands on a log-frequency / dB-gain grid. Uses Audio EQ Cookbook math.
 *
 * Supports: peaking, lowShelf, highShelf, highpass, lowpass filter types.
 */

import React, { useCallback, useRef, useEffect, useMemo } from 'react';
import { resolveColor, withAlpha } from '@components/ui/controlColor';
import { useHiDpiCanvas, prepareHiDpiCanvas } from '@/hooks/useHiDpiCanvas';
import { useEqSpectrum } from '@/hooks/useEqSpectrum';
import { useAudioStore } from '@stores/useAudioStore';
import { EqSpectrumLegend } from './EqSpectrumLegend';

const FREQ_MIN = 20;
const FREQ_MAX = 20000;
const LOG_MIN = Math.log10(FREQ_MIN);
const LOG_MAX = Math.log10(FREQ_MAX);

export type EQBandType = 'peaking' | 'lowShelf' | 'highShelf' | 'highpass' | 'lowpass';

export interface EQBand {
  type: EQBandType;
  freq: number;    // Hz
  gain: number;    // dB (ignored for HP/LP)
  q: number;       // Q factor
}

interface EQCurveProps {
  /** The equaliser effect whose live signal is drawn behind the curve. */
  effectId: string;
  bands: EQBand[];
  color?: string;
  width?: number;
  height?: number;
  dbRange?: number;    // ±dB range (default 18)
  sampleRate?: number; // default 48000
}

// Biquad coefficient computation (Audio EQ Cookbook)
function computeBiquadCoeffs(type: EQBandType, freq: number, gain: number, q: number, sr: number) {
  const w0 = (2 * Math.PI * Math.max(1, Math.min(sr / 2 - 1, freq))) / sr;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * Math.max(0.01, q));
  const A = Math.pow(10, gain / 40);

  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;

  switch (type) {
    case 'peaking':
      b0 = 1 + alpha * A;
      b1 = -2 * cosW0;
      b2 = 1 - alpha * A;
      a0 = 1 + alpha / A;
      a1 = -2 * cosW0;
      a2 = 1 - alpha / A;
      break;
    case 'lowShelf': {
      const sq = 2 * Math.sqrt(A) * alpha;
      b0 = A * ((A + 1) - (A - 1) * cosW0 + sq);
      b1 = 2 * A * ((A - 1) - (A + 1) * cosW0);
      b2 = A * ((A + 1) - (A - 1) * cosW0 - sq);
      a0 = (A + 1) + (A - 1) * cosW0 + sq;
      a1 = -2 * ((A - 1) + (A + 1) * cosW0);
      a2 = (A + 1) + (A - 1) * cosW0 - sq;
      break;
    }
    case 'highShelf': {
      const sq = 2 * Math.sqrt(A) * alpha;
      b0 = A * ((A + 1) + (A - 1) * cosW0 + sq);
      b1 = -2 * A * ((A - 1) + (A + 1) * cosW0);
      b2 = A * ((A + 1) + (A - 1) * cosW0 - sq);
      a0 = (A + 1) - (A - 1) * cosW0 + sq;
      a1 = 2 * ((A - 1) - (A + 1) * cosW0);
      a2 = (A + 1) - (A - 1) * cosW0 - sq;
      break;
    }
    case 'highpass':
      b0 = (1 + cosW0) / 2;
      b1 = -(1 + cosW0);
      b2 = (1 + cosW0) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cosW0;
      a2 = 1 - alpha;
      break;
    case 'lowpass':
      b0 = (1 - cosW0) / 2;
      b1 = 1 - cosW0;
      b2 = (1 - cosW0) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cosW0;
      a2 = 1 - alpha;
      break;
    default:
      b0 = 1; b1 = 0; b2 = 0; a0 = 1; a1 = 0; a2 = 0;
  }

  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

// Compute magnitude response at a given frequency
function magnitudeResponse(
  coeffs: { b0: number; b1: number; b2: number; a1: number; a2: number },
  freq: number,
  sr: number,
): number {
  const w = (2 * Math.PI * freq) / sr;
  const cosW = Math.cos(w);
  const cos2W = Math.cos(2 * w);
  const sinW = Math.sin(w);
  const sin2W = Math.sin(2 * w);

  const numReal = coeffs.b0 + coeffs.b1 * cosW + coeffs.b2 * cos2W;
  const numImag = -(coeffs.b1 * sinW + coeffs.b2 * sin2W);
  const denReal = 1 + coeffs.a1 * cosW + coeffs.a2 * cos2W;
  const denImag = -(coeffs.a1 * sinW + coeffs.a2 * sin2W);

  const numMag = Math.sqrt(numReal * numReal + numImag * numImag);
  const denMag = Math.sqrt(denReal * denReal + denImag * denImag);

  return numMag / (denMag || 1e-10);
}

export const EQCurve: React.FC<EQCurveProps> = ({
  effectId,
  bands,
  color = 'var(--color-accent)',
  width: widthProp = 300,
  height: heightProp = 120,
  dbRange = 18,
  sampleRate = 48000,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useHiDpiCanvas(canvasRef, widthProp, heightProp);
  const { width, height } = size;

  // Pre-compute band coefficients
  const bandCoeffs = useMemo(
    () => bands.map(b => computeBiquadCoeffs(b.type, b.freq, b.gain, b.q, sampleRate)),
    [bands, sampleRate],
  );

  // Memoised: the spectrum redraws every frame, the response only changes with the bands.
  const points = useMemo(() => {
    const numPoints = Math.min(width * 2, 512);
    const out: [number, number][] = [];
    for (let i = 0; i < numPoints; i++) {
      const freq = Math.pow(10, LOG_MIN + (i / (numPoints - 1)) * (LOG_MAX - LOG_MIN));
      // Multiply all band responses together
      let totalMag = 1;
      for (const coeffs of bandCoeffs) {
        totalMag *= magnitudeResponse(coeffs, freq, sampleRate);
      }
      const db = 20 * Math.log10(totalMag || 1e-10);
      const clampedDb = Math.max(-dbRange, Math.min(dbRange, db));
      out.push([(i / (numPoints - 1)) * width, ((dbRange - clampedDb) / (2 * dbRange)) * height]);
    }
    return out;
  }, [bandCoeffs, dbRange, sampleRate, width, height]);

  const drawRef = useRef<(() => void) | null>(null);
  const getNodes = useCallback(
    () => useAudioStore.getState().toneEngineInstance?.getEffectNodes(effectId) ?? [],
    [effectId],
  );
  const paintSpectrum = useEqSpectrum(getNodes, drawRef);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = prepareHiDpiCanvas(canvas, size);
    if (!ctx) return;

    // Background
    ctx.fillStyle = resolveColor('var(--color-bg)');
    ctx.fillRect(0, 0, width, height);

    paintSpectrum(ctx, 0, 0, width, height);

    // Grid lines
    ctx.strokeStyle = resolveColor('var(--color-border)');
    ctx.lineWidth = 0.5;

    // Frequency grid (decades)
    for (const f of [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]) {
      const x = ((Math.log10(f) - LOG_MIN) / (LOG_MAX - LOG_MIN)) * width;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }

    // dB grid
    ctx.strokeStyle = resolveColor('var(--color-border)');
    for (let db = -dbRange; db <= dbRange; db += 6) {
      const y = ((dbRange - db) / (2 * dbRange)) * height;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // Zero line
    ctx.strokeStyle = resolveColor('var(--color-border-light)');
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();

    // Frequency labels
    ctx.fillStyle = resolveColor('var(--color-text-muted)');
    ctx.font = '8px monospace';
    ctx.textAlign = 'center';
    for (const [f, label] of [[100, '100'], [1000, '1k'], [10000, '10k']] as const) {
      const x = ((Math.log10(f) - LOG_MIN) / (LOG_MAX - LOG_MIN)) * width;
      ctx.fillText(label, x, height - 2);
    }

    // Draw filled area
    ctx.beginPath();
    ctx.moveTo(points[0][0], height / 2);
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.lineTo(points[points.length - 1][0], height / 2);
    ctx.closePath();

    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, withAlpha(color, 0x30 / 255));
    gradient.addColorStop(0.5, withAlpha(color, 0x08 / 255));
    gradient.addColorStop(1, withAlpha(color, 0x30 / 255));
    ctx.fillStyle = gradient;
    ctx.fill();

    // Draw curve line
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) {
      ctx.lineTo(points[i][0], points[i][1]);
    }
    ctx.strokeStyle = resolveColor(color);
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Draw band frequency markers
    ctx.fillStyle = withAlpha(color, 0x80 / 255);
    for (const band of bands) {
      if (band.gain === 0 && band.type === 'peaking') continue;
      const x = ((Math.log10(Math.max(FREQ_MIN, Math.min(FREQ_MAX, band.freq))) - LOG_MIN) / (LOG_MAX - LOG_MIN)) * width;
      ctx.beginPath();
      ctx.arc(x, height / 2, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [points, bands, color, size, width, height, dbRange, paintSpectrum]);

  useEffect(() => {
    drawRef.current = draw;
    draw();
  }, [draw]);

  return (
    <div>
      <canvas
        ref={canvasRef}
        style={{
          width: '100%',
          height: `${heightProp}px`,
          borderRadius: 4,
          display: 'block',
        }}
      />
      <EqSpectrumLegend />
    </div>
  );
};
