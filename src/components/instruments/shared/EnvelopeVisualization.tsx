/**
 * EnvelopeVisualization - Furnace-inspired ADSR/volume envelope curve
 *
 * Draws a visual representation of an ADSR-style volume envelope, modelled
 * after Furnace tracker's drawFMEnv / drawGBEnv pattern (insEdit.cpp:1789).
 *
 * Supports two modes:
 *  - 'adsr':  standard 4-stage attack/decay/sustain/release with rate-based timing
 *  - 'steps': explicit volume steps (SoundMon-style: attackVol, decayVol, etc.)
 *
 * Usage:
 *   // FM-style (rate-based):
 *   <EnvelopeVisualization mode="adsr" ar={20} dr={15} d2r={0} rr={8} sl={6} tl={0} maxTl={127} />
 *
 *   // SoundMon-style (volume+speed per stage):
 *   <EnvelopeVisualization
 *     mode="steps"
 *     attackVol={60} attackSpeed={4}
 *     decayVol={40}  decaySpeed={3}
 *     sustainVol={32} sustainLen={16}
 *     releaseVol={0} releaseSpeed={6}
 *     maxVol={64}
 *   />
 */

import React, { useRef, useEffect, useCallback, useState } from 'react';
import { msEnvelopeLayout } from '../curves/commonCurveModels';
import { canvasPixelRatio } from '@/lib/canvasPixelRatio';
import { useCanvasPixelRatio } from '@hooks/useCanvasPixelRatio';
import { resolveColor, withAlpha } from '@components/ui/controlColor';
import { useThemeRevision } from '@hooks/useThemeRevision';

// ── Shared style constants ─────────────────────────────────────────────────────

// Theme tokens, resolved at draw time so the canvas follows the theme and the colour mode.
const COLOR_ENV        = 'var(--color-accent-highlight)'; // main envelope line
const COLOR_GRID       = 'var(--color-border)';
const COLOR_BACKGROUND = 'var(--color-bg-secondary)';
const COLOR_LABEL      = 'var(--color-text-muted)';
const sustainOf = (color: string): string => withAlpha(color, 0.35);              // sustain guide and fill
const releaseFill = (): string => withAlpha(plotInk('var(--color-error)', 3), 0.18); // release region fill

// ── Types ──────────────────────────────────────────────────────────────────────

interface ADSRProps {
  mode: 'adsr';
  /** Attack rate  0-31 (higher = faster) */
  ar: number;
  /** Decay rate   0-31 */
  dr: number;
  /** Decay-2 rate 0-31 (sustain decay) */
  d2r?: number;
  /** Release rate 0-15 */
  rr: number;
  /** Sustain level 0-15 (0 = silent, 15 = max) */
  sl: number;
  /** Total level (attenuation): 0 = loudest. Range depends on chip. */
  tl: number;
  maxTl?: number;   // Default: 127
  maxRate?: number; // Default: 31
  width?: number | 'auto';
  height?: number;
  color?: string;
  backgroundColor?: string;
  border?: string;
}

interface LinearProps {
  mode: 'linear';
  /** Attack time 0–1 (0 = instant, 1 = maximum) */
  attack: number;
  /** Decay time 0–1 */
  decay: number;
  /** Sustain level 0–1 (0 = silent, 1 = full volume) */
  sustain: number;
  /** Release time 0–1 */
  release: number;
  width?: number | 'auto';
  height?: number;
  color?: string;
  backgroundColor?: string;
  border?: string;
}

interface StepsProps {
  mode: 'steps';
  /** Volume after attack phase (0–maxVol) */
  attackVol: number;
  /** Steps / ticks for attack ramp */
  attackSpeed: number;
  /** Volume after decay phase */
  decayVol: number;
  /** Steps for decay ramp */
  decaySpeed: number;
  /** Sustain hold volume */
  sustainVol: number;
  /** Ticks to hold sustain */
  sustainLen: number;
  /** Target volume of release (typically 0) */
  releaseVol?: number;
  /** Steps for release ramp */
  releaseSpeed: number;
  /** Max volume value (e.g. 64 for SoundMon) */
  maxVol: number;
  width?: number | 'auto';
  height?: number;
  color?: string;
  backgroundColor?: string;
  border?: string;
}

interface SIDProps {
  mode: 'sid';
  /** Attack nibble 0-15 (index into SID attack timing table) */
  attack: number;
  /** Decay nibble 0-15 (index into SID decay timing table) */
  decay: number;
  /** Sustain nibble 0-15 (0 = silent, 15 = full volume) */
  sustain: number;
  /** Release nibble 0-15 (index into SID decay timing table) */
  release: number;
  width?: number | 'auto';
  height?: number;
  color?: string;
  backgroundColor?: string;
  border?: string;
}

// SID 6581/8580 ADSR timing tables — canonical source in GTVisualMapping
import { ATTACK_MS as SID_ATTACK_MS, DECAY_MS as SID_DECAY_MS } from '@/lib/gtultra/GTVisualMapping';
import { clearPlot, plotGrid, plotInk } from '@components/visualization/plotDisplay';

interface MSProps {
  mode: 'ms';
  /** Attack time in milliseconds */
  attack: number;
  /** Decay time in milliseconds */
  decay: number;
  /** Sustain level 0-100 (percentage) */
  sustain: number;
  /** Release time in milliseconds */
  release: number;
  width?: number | 'auto';
  height?: number;
  color?: string;
  backgroundColor?: string;
  border?: string;
}

export type EnvelopeVisualizationProps = ADSRProps | LinearProps | StepsProps | SIDProps | MSProps;

// ── Component ──────────────────────────────────────────────────────────────────

export const EnvelopeVisualization: React.FC<EnvelopeVisualizationProps> = (props) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [measuredWidth, setMeasuredWidth] = useState<number>(0);
  const pixelRatio = useCanvasPixelRatio(); // re-draw on a look switch

  const isAuto = props.width === 'auto';
  const w: number = isAuto ? measuredWidth : (typeof props.width === 'number' ? props.width : 280);
  const h = props.height ?? 72;
  const themeRevision = useThemeRevision(); // re-draw on a theme or mode switch
  const strokeColor = plotInk(props.color ?? COLOR_ENV);
  const bgColor = resolveColor(props.backgroundColor ?? COLOR_BACKGROUND);
  const borderStyle = props.border ?? '1px solid var(--color-border)';

  // ResizeObserver for width='auto'
  useEffect(() => {
    if (!isAuto) return;
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const cr = entry.contentRect;
        if (cr.width > 0) setMeasuredWidth(Math.floor(cr.width));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [isAuto]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || w === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = canvasPixelRatio();
    canvas.width        = w * dpr;
    canvas.height       = h * dpr;
    canvas.style.width  = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.scale(dpr, dpr);

    // Background + grid
    clearPlot(ctx, w, h, bgColor);
    ctx.strokeStyle = plotGrid(COLOR_GRID);
    ctx.lineWidth   = 1;
    for (let i = 1; i < 4; i++) {
      const y = (h / 4) * i;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    if (props.mode === 'adsr') {
      drawADSR(ctx, w, h, props, strokeColor);
    } else if (props.mode === 'linear') {
      drawLinear(ctx, w, h, props, strokeColor);
    } else if (props.mode === 'sid') {
      drawSID(ctx, w, h, props, strokeColor);
    } else if (props.mode === 'ms') {
      drawMS(ctx, w, h, props, strokeColor);
    } else {
      drawSteps(ctx, w, h, props, strokeColor);
    }
  }, [props, w, h, strokeColor, bgColor, pixelRatio, themeRevision]);

  useEffect(() => { draw(); }, [draw]);

  const canvasEl = (
    <canvas
      ref={canvasRef}
      style={{ display: 'block', borderRadius: 4, border: borderStyle }}
    />
  );

  if (isAuto) {
    return (
      <div ref={containerRef} style={{ width: '100%' }}>
        {canvasEl}
      </div>
    );
  }

  return canvasEl;
};

// ── ADSR mode (FM-style rate-based) ───────────────────────────────────────────

function drawADSR(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  p: ADSRProps,
  color: string,
) {
  const maxTl   = p.maxTl   ?? 127;
  const maxRate = p.maxRate  ?? 31;
  const d2r     = p.d2r     ?? 0;

  // Normalised amplitude (0 = silent = bottom, 1 = peak = top)
  const amp = 1.0 - p.tl / maxTl;       // peak amplitude after attack

  // Normalised x-positions (0..1 across canvas)
  // Attack rate: 0 = instant, maxRate = silent forever
  const arFrac  = (maxRate - p.ar) / maxRate;         // 0 = instant attack
  const drFrac  = (p.sl / 15) * ((maxRate - p.dr) / maxRate); // decay portion
  const d2rFrac = ((15 - p.sl) / 15) * ((31 - d2r) / 31);
  const rrFrac  = (15 - p.rr) / 15;

  // Compress A/D section to left half, R to right half
  const xA  = arFrac  * 0.45;          // peak of AR
  const xD  = xA + drFrac * 0.45;     // end of DR (sustain start)
  const xD2 = xD + d2rFrac * 0.45;    // end of D2R
  const xR  = rrFrac;                  // release end (in right half)

  // Y positions (canvas: 0 = top = loud, h = bottom = silent)
  const yPeak    = (1 - amp) * h;                // height of attack peak
  const ySustain = (1 - (amp * (p.sl / 15))) * h; // sustain level Y

  // Release region (shaded triangle)
  ctx.fillStyle = releaseFill();
  ctx.beginPath();
  ctx.moveTo(0, yPeak);
  ctx.lineTo(xR * w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fill();

  // Sustain guide lines
  if (p.sl < 15) {
    ctx.strokeStyle = sustainOf(color);
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(xD * w, ySustain); ctx.lineTo(w, ySustain); ctx.stroke();
    ctx.setLineDash([]);
  }

  // Envelope curve
  ctx.strokeStyle = color;
  ctx.lineWidth   = 2;
  ctx.beginPath();
  ctx.moveTo(0, h);                // start: silence

  if (p.ar === 0) {
    // AR = 0: never attacks, stays silent
    ctx.lineTo(w, h);
  } else {
    ctx.lineTo(xA * w, yPeak);    // Attack
    ctx.lineTo(xD * w, ySustain); // Decay

    if (d2r > 0) {
      ctx.lineTo(xD2 * w, h);    // D2R to silence
    } else {
      ctx.lineTo(w, ySustain);   // Hold sustain forever
    }
  }
  ctx.stroke();

  // Axis labels
  ctx.fillStyle   = plotInk(COLOR_LABEL);
  ctx.font        = '8px monospace';
  ctx.fillText('A', xA * w + 2, yPeak - 3 > 8 ? yPeak - 3 : yPeak + 9);
  ctx.fillText('D', xD * w + 2, ySustain - 3 > 8 ? ySustain - 3 : 9);
  ctx.fillText('R', 2, h - 4);
}

// ── Linear mode (normalised 0-1 A/D/S/R times + sustain level) ────────────────

function drawLinear(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  p: LinearProps,
  color: string,
) {
  const a = Math.max(0, Math.min(1, p.attack));
  const d = Math.max(0, Math.min(1, p.decay));
  const s = Math.max(0, Math.min(1, p.sustain));
  const r = Math.max(0, Math.min(1, p.release));

  // Time-proportional layout with a fixed sustain-hold fraction for display
  const HOLD  = 0.25;
  const total = a + d + HOLD + r;
  const toX = (t: number) => (t / total) * w;

  const xA = toX(a);
  const xD = toX(a + d);
  const xS = toX(a + d + HOLD); // xR = w

  const yTop = 2;
  const ySus = yTop + (1 - s) * (h - yTop - 2);

  // Sustain region fill
  ctx.fillStyle = sustainOf(color);
  ctx.fillRect(xD, 0, xS - xD, h);

  // Envelope curve
  ctx.strokeStyle = color;
  ctx.lineWidth   = 2;
  ctx.lineJoin    = 'round';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(xA, yTop);
  ctx.lineTo(xD, ySus);
  ctx.lineTo(xS, ySus);
  ctx.lineTo(w, h);
  ctx.stroke();

  // Phase labels
  ctx.fillStyle = plotInk(COLOR_LABEL);
  ctx.font      = '8px monospace';
  ctx.textAlign = 'center';
  const mid = (x1: number, x2: number) => (x1 + x2) / 2;
  if (xA > 10) ctx.fillText('A', mid(0,  xA), h - 4);
  ctx.fillText('D', mid(xA, xD), h - 4);
  ctx.fillText('S', mid(xD, xS), h - 4);
  ctx.fillText('R', mid(xS, w),  h - 4);
  ctx.textAlign = 'left';
}

// ── Steps mode (SoundMon-style explicit volume+speed) ─────────────────────────

function drawSteps(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  p: StepsProps,
  color: string,
) {
  const { attackVol, attackSpeed, decayVol, decaySpeed,
          sustainVol, sustainLen, releaseSpeed, maxVol } = p;
  const releaseVol = p.releaseVol ?? 0;

  // Normalise all speeds/lengths to proportional widths
  // Use a log-ish scale so very different speeds are still visible
  const atkW  = Math.max(1, attackSpeed  + 1);
  const decW  = Math.max(1, decaySpeed   + 1);
  const susW  = Math.max(1, Math.min(sustainLen, 48)); // cap sustain display
  const relW  = Math.max(1, releaseSpeed + 1);
  const total = atkW + decW + susW + relW;

  const toX = (x: number) => (x / total) * w;
  const toY = (v: number) => h - (v / maxVol) * h;

  // Sustain region fill
  const xSusStart = toX(atkW + decW);
  const xSusEnd   = toX(atkW + decW + susW);
  ctx.fillStyle = sustainOf(color);
  ctx.fillRect(xSusStart, 0, xSusEnd - xSusStart, h);

  // Envelope line
  ctx.strokeStyle = color;
  ctx.lineWidth   = 2;
  ctx.lineJoin    = 'round';
  ctx.beginPath();
  ctx.moveTo(0, h);                              // origin: silence

  const x1 = toX(atkW);
  const x2 = toX(atkW + decW);
  const x3 = xSusEnd;
  const x4 = toX(total);

  ctx.lineTo(x1, toY(attackVol));               // Attack peak
  ctx.lineTo(x2, toY(decayVol));                // End of decay
  ctx.lineTo(x3, toY(sustainVol));              // End of sustain (may differ from decay end)
  ctx.lineTo(x4, toY(releaseVol));              // End of release
  ctx.stroke();

  // Phase labels
  ctx.fillStyle = plotInk(COLOR_LABEL);
  ctx.font      = '8px monospace';
  ctx.fillText('A', 2,    h - 4);
  ctx.fillText('D', x1 + 2, h - 4);
  ctx.fillText('S', xSusStart + 3, h - 4);
  ctx.fillText('R', x3 + 2, h - 4);

  // Sustain level dashed guide
  ctx.strokeStyle  = sustainOf(color);
  ctx.lineWidth    = 1;
  ctx.setLineDash([3, 5]);
  ctx.beginPath(); ctx.moveTo(x2, toY(sustainVol)); ctx.lineTo(w, toY(sustainVol)); ctx.stroke();
  ctx.setLineDash([]);
}

// ── SID mode (C64 SID 4-bit nibble ADSR) ─────────────────────────────────────

function drawSID(
  ctx: CanvasRenderingContext2D,
  w: number, h: number,
  p: SIDProps, color: string,
) {
  const atkMs = SID_ATTACK_MS[Math.min(15, Math.max(0, p.attack))];
  const decMs = SID_DECAY_MS[Math.min(15, Math.max(0, p.decay))];
  const susLevel = Math.min(15, Math.max(0, p.sustain)) / 15;
  const relMs = SID_DECAY_MS[Math.min(15, Math.max(0, p.release))];
  const susHoldMs = 200;
  const totalMs = atkMs + decMs + susHoldMs + relMs;
  if (totalMs === 0) return;

  const tx = (ms: number) => (ms / totalMs) * w;
  const xA = tx(atkMs);
  const xD = tx(atkMs + decMs);
  const xS = tx(atkMs + decMs + susHoldMs);
  const ySus = h * (1 - susLevel);

  // Fill under curve
  ctx.beginPath();
  ctx.moveTo(0, h); ctx.lineTo(xA, 2); ctx.lineTo(xD, ySus);
  ctx.lineTo(xS, ySus); ctx.lineTo(w, h); ctx.closePath();
  ctx.fillStyle = color; ctx.globalAlpha = 0.12; ctx.fill(); ctx.globalAlpha = 1;

  // Envelope curve
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(0, h); ctx.lineTo(xA, 2); ctx.lineTo(xD, ySus);
  ctx.lineTo(xS, ySus); ctx.lineTo(w, h); ctx.stroke();

  // Phase labels
  ctx.fillStyle = plotInk(COLOR_LABEL); ctx.font = '8px monospace'; ctx.textAlign = 'center';
  const mid = (x1: number, x2: number) => (x1 + x2) / 2;
  if (xA > 12) ctx.fillText('A', mid(0, xA), h - 4);
  ctx.fillText('D', mid(xA, xD), h - 4);
  ctx.fillText('S', mid(xD, xS), h - 4);
  ctx.fillText('R', mid(xS, w), h - 4);
  ctx.textAlign = 'left';
}

// ── MS mode (millisecond-based ADSR) ─────────────────────────────────────────

function drawMS(
  ctx: CanvasRenderingContext2D,
  w: number, h: number,
  p: MSProps, color: string,
) {
  const { atkMs, decMs, sus: susLevel, holdMs: susHoldMs, totalMs } = msEnvelopeLayout(p.attack, p.decay, p.sustain, p.release);
  if (totalMs === 0) return;

  const tx = (ms: number) => (ms / totalMs) * w;
  const xA = tx(atkMs);
  const xD = tx(atkMs + decMs);
  const xS = tx(atkMs + decMs + susHoldMs);
  const ySus = 2 + (1 - susLevel) * (h - 4);

  // Fill under curve
  ctx.beginPath();
  ctx.moveTo(0, h); ctx.lineTo(xA, 2); ctx.lineTo(xD, ySus);
  ctx.lineTo(xS, ySus); ctx.lineTo(w, h); ctx.closePath();
  ctx.fillStyle = color; ctx.globalAlpha = 0.12; ctx.fill(); ctx.globalAlpha = 1;

  // Sustain dashed guide
  ctx.strokeStyle = sustainOf(color);
  ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
  ctx.beginPath(); ctx.moveTo(xD, ySus); ctx.lineTo(xS, ySus); ctx.stroke();
  ctx.setLineDash([]);

  // Envelope curve
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(0, h); ctx.lineTo(xA, 2); ctx.lineTo(xD, ySus);
  ctx.lineTo(xS, ySus); ctx.lineTo(w, h); ctx.stroke();

  // Phase labels
  ctx.fillStyle = plotInk(COLOR_LABEL); ctx.font = '8px monospace'; ctx.textAlign = 'center';
  const mid = (x1: number, x2: number) => (x1 + x2) / 2;
  if (xA > 12) ctx.fillText('A', mid(0, xA), h - 4);
  ctx.fillText('D', mid(xA, xD), h - 4);
  ctx.fillText('S', mid(xD, xS), h - 4);
  ctx.fillText('R', mid(xS, w), h - 4);
  ctx.textAlign = 'left';
}

export default EnvelopeVisualization;
