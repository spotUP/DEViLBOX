/**
 * MacroEditor - Full-featured Furnace-style macro editor (enhanced)
 *
 * Based on Furnace tracker's macro editing (insEdit.cpp drawMacroEdit)
 * Features:
 * - Canvas-based value drawing with mouse drag
 * - Shift+drag line-draw mode for smooth envelopes
 * - Loop and release point markers (click-to-set)
 * - Playback position cursor (live tracking when playing)
 * - Hover tooltip with value + musical interpretation (note names for ARP)
 * - Note reference guide lines for ARP macros (Root, 3rd, 5th, Oct)
 * - Preset pattern library (Zap button, click-toggle dropdown)
 * - Macro length control + speed setting
 */

import React, { useRef, useEffect, useState, useCallback } from 'react';
import { FurnaceMacroType, type FurnaceMacro } from '@typedefs/instrument';
import { RotateCcw, Plus, Minus, Repeat, Flag, Zap } from 'lucide-react';
import { withAlpha } from '@components/ui/controlColor';
import { useThemeRevision } from '@hooks/useThemeRevision';
import { macroCode, type MacroRange } from '@/lib/furnace/chipMacroProfiles';
import { MACRO_OPEN_KIND } from '@/lib/furnace/macroUnits';

import { Button } from '../../ui/Button';
import { clearPlot, plotGrid, plotInk } from '@components/visualization/plotDisplay';
// ── Types ──────────────────────────────────────────────────────────────────────

interface MacroEditorProps {
  macro: FurnaceMacro;
  macroType: number;
  onChange: (macro: FurnaceMacro) => void;
  minValue?: number;
  maxValue?: number;
  height?: number;
  color?: string;
  label?: string;
  bipolar?: boolean;      // For pitch/arp macros that can be negative
  playbackPosition?: number; // Current playing step (undefined = not playing)
  /** Names for enumerated values, indexed by value (duty cycles, noise modes). */
  valueNames?: readonly string[];
  /** Most steps the target driver keeps. Default 256. */
  maxSteps?: number;
  /** False hides the release control (the driver drops release points). */
  allowRelease?: boolean;
  /** False hides the speed control (the driver plays speed 1 only). */
  allowSpeed?: boolean;
}

interface MacroListEditorProps {
  macros: FurnaceMacro[];
  onChange: (macros: FurnaceMacro[]) => void;
  chipType?: number;
  playbackPositions?: Record<number, number>; // macroType → current playback step
  /** Names to show, and the only macro types offered by Add, when a voice uses a few slots with its own meaning (SSG). */
  labels?: Readonly<Record<number, string>>;
  /** Value range per macro type, when the target driver keeps a different range than the default. */
  ranges?: Readonly<Partial<Record<number, MacroRange>>>;
  /** Names for enumerated values per macro type. */
  valueNames?: Readonly<Partial<Record<number, readonly string[]>>>;
  /** Most steps per macro type the target driver keeps. */
  maxSteps?: Readonly<Partial<Record<number, number>>>;
  allowRelease?: boolean;
  allowSpeed?: boolean;
  /** One line above the macros: what the target driver does with them. */
  note?: string;
  /** Show and offer only these macro types; the others stay in `macros` untouched (Waveform Studio lanes). */
  types?: readonly number[];
  /** Hide and do not offer these macro types; they stay in `macros` untouched (another view shows them). */
  hideTypes?: readonly number[];
}

/** True when a macro type passes the show (`types`) and hide (`hideTypes`) filters. */
const macroTypeShown = (code: number, types?: readonly number[], hideTypes?: readonly number[]): boolean =>
  (!types || types.includes(code)) && !hideTypes?.includes(code);

/** Indices into `macros` of the macros to show; all when neither filter is given. */
export function shownMacroIndices(macros: readonly FurnaceMacro[], types?: readonly number[], hideTypes?: readonly number[]): number[] {
  return macros.flatMap((m, i) => (macroTypeShown(macroCode(m), types, hideTypes) ? [i] : []));
}

// ── Macro type metadata ────────────────────────────────────────────────────────

const MACRO_TYPE_NAMES: Record<number, string> = {
  [FurnaceMacroType.VOL]:         'Volume',
  [FurnaceMacroType.ARP]:         'Arpeggio',
  [FurnaceMacroType.DUTY]:        'Duty',
  [FurnaceMacroType.WAVE]:        'Waveform',
  [FurnaceMacroType.PITCH]:       'Pitch',
  [FurnaceMacroType.EX1]:         'Extra 1',
  [FurnaceMacroType.EX2]:         'Extra 2',
  [FurnaceMacroType.EX3]:         'Extra 3',
  [FurnaceMacroType.ALG]:         'Algorithm',
  [FurnaceMacroType.FB]:          'Feedback',
  [FurnaceMacroType.FMS]:         'FM LFO Speed',
  [FurnaceMacroType.AMS]:         'AM LFO Speed',
  [FurnaceMacroType.PAN_L]:       'Pan Left',
  [FurnaceMacroType.PAN_R]:       'Pan Right',
  [FurnaceMacroType.PHASE_RESET]: 'Phase Reset',
  [FurnaceMacroType.EX4]:         'Extra 4',
  [FurnaceMacroType.EX5]:         'Extra 5',
  [FurnaceMacroType.EX6]:         'Extra 6',
  [FurnaceMacroType.EX7]:         'Extra 7',
  [FurnaceMacroType.EX8]:         'Extra 8',
  [FurnaceMacroType.FMS2]:        'FM LFO Speed 2',
  [FurnaceMacroType.AMS2]:        'AM LFO Speed 2',
};

// ── ARP note reference lines (musical intervals) ──────────────────────────────

const ARP_NOTE_REFS = [
  { value: -12, label: '−Oct', color: 'var(--color-accent-highlight)', alpha: 0.45 },
  { value:  -7, label: '−5th', color: 'var(--color-accent-highlight)', alpha: 0.22 },
  { value:  -5, label: '−4th', color: 'var(--color-accent-highlight)', alpha: 0.18 },
  { value:  -4, label: '−M3',  color: 'var(--color-accent-highlight)', alpha: 0.18 },
  { value:  -3, label: '−m3',  color: 'var(--color-accent-highlight)', alpha: 0.18 },
  { value:   0, label: 'Root', color: 'var(--color-success)', alpha: 0.65 },
  { value:   3, label: 'm3',   color: 'var(--color-accent-highlight)', alpha: 0.18 },
  { value:   4, label: 'M3',   color: 'var(--color-accent-highlight)', alpha: 0.18 },
  { value:   5, label: '4th',  color: 'var(--color-accent-highlight)', alpha: 0.18 },
  { value:   7, label: '5th',  color: 'var(--color-accent-highlight)', alpha: 0.45 },
  { value:   9, label: 'M6',   color: 'var(--color-accent-highlight)', alpha: 0.22 },
  { value:  10, label: 'm7',   color: 'var(--color-accent-highlight)', alpha: 0.18 },
  { value:  12, label: '+Oct', color: 'var(--color-accent-highlight)', alpha: 0.45 },
] as const;

// ── Preset patterns ────────────────────────────────────────────────────────────

interface MacroPreset {
  name: string;
  data: number[];
  loop?: number;
  release?: number;
}

const MACRO_PRESETS: Partial<Record<number, MacroPreset[]>> = {
  [FurnaceMacroType.VOL]: [
    { name: 'Fade In',   data: [0, 2, 4, 6, 8, 10, 12, 14, 15, 15, 15, 15, 15, 15, 15, 15] },
    { name: 'Fade Out',  data: [15, 13, 11, 9, 7, 5, 3, 1, 0] },
    { name: 'Tremolo',   data: [15, 8, 15, 8, 15, 8, 15, 8], loop: 0 },
    { name: 'Gate',      data: [15, 15, 15, 15, 0, 0, 0, 0], loop: 0 },
    { name: 'Staccato',  data: [15, 0, 0, 0], loop: 0 },
    { name: 'Organ',     data: [12, 12, 12, 12, 12, 12, 12, 12, 8, 8, 8, 8, 6, 6, 5, 4], loop: 2, release: 8 },
    { name: 'Piano',     data: [15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0] },
  ],
  [FurnaceMacroType.ARP]: [
    { name: 'Major',     data: [0, 4, 7, 0, 4, 7], loop: 0 },
    { name: 'Minor',     data: [0, 3, 7, 0, 3, 7], loop: 0 },
    { name: 'Power',     data: [0, 7, 0, 7], loop: 0 },
    { name: 'Octave',    data: [0, 12, 0, 12], loop: 0 },
    { name: 'Maj 7th',   data: [0, 4, 7, 11], loop: 0 },
    { name: 'Dom 7th',   data: [0, 4, 7, 10], loop: 0 },
    { name: 'Min 7th',   data: [0, 3, 7, 10], loop: 0 },
    { name: 'Chromatic', data: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], loop: 0 },
    { name: 'Diminished',data: [0, 3, 6, 0, 3, 6], loop: 0 },
  ],
  [FurnaceMacroType.PITCH]: [
    { name: 'Vibrato',   data: [0, 2, 4, 2, 0, -2, -4, -2], loop: 0 },
    { name: 'Vib Fast',  data: [0, 4, 0, -4, 0, 4, 0, -4], loop: 0 },
    { name: 'Trill',     data: [0, 2, 0, 2, 0, 2, 0, 2], loop: 0 },
    { name: 'Bend Up',   data: [0, 2, 4, 6, 8, 10, 12] },
    { name: 'Bend Down', data: [0, -2, -4, -6, -8, -10, -12] },
    { name: 'Drop',      data: [0, 0, 0, 0, 0, -3, -6, -9, -12] },
    { name: 'Scoop',     data: [-8, -6, -4, -2, 0] },
  ],
  [FurnaceMacroType.DUTY]: [
    { name: 'Square',    data: [2] },
    { name: 'Pulse 25%', data: [1] },
    { name: 'Pulse 12%', data: [0] },
    { name: 'PWM Up',    data: [0, 0, 1, 1, 2, 2, 3, 3], loop: 0 },
    { name: 'PWM Down',  data: [3, 3, 2, 2, 1, 1, 0, 0], loop: 0 },
    { name: 'PWM Slow',  data: [0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1], loop: 0 },
  ],
};

// ── Value display formatting ───────────────────────────────────────────────────

function formatMacroValue(value: number, macroType: number, valueNames?: readonly string[]): string {
  const named = valueNames?.[value];
  if (named) return `${value} (${named})`;
  const sign = (v: number) => v > 0 ? `+${v}` : `${v}`;
  switch (macroType) {
    case FurnaceMacroType.ARP: {
      const ref = ARP_NOTE_REFS.find(r => r.value === value);
      return ref ? `${sign(value)} (${ref.label})` : sign(value);
    }
    case FurnaceMacroType.PITCH:
      return sign(value);
    case FurnaceMacroType.VOL:
      return `Vol ${value}`;
    case FurnaceMacroType.DUTY:
      return `Duty ${value}`;
    case FurnaceMacroType.WAVE:
      return `Wave ${value}`;
    default:
      return `${value}`;
  }
}

// ── MacroEditor component ──────────────────────────────────────────────────────

export const MacroEditor: React.FC<MacroEditorProps> = ({
  macro,
  macroType,
  onChange,
  minValue = 0,
  maxValue = 15,
  height = 120,
  color = 'var(--color-accent)',
  label,
  bipolar = false,
  playbackPosition,
  valueNames,
  maxSteps = 256,
  allowRelease = true,
  allowSpeed = true,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const themeRevision = useThemeRevision(); // re-draw on a theme or mode switch
  const containerRef = useRef<HTMLDivElement>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [isSettingLoop, setIsSettingLoop] = useState(false);
  const [isSettingRelease, setIsSettingRelease] = useState(false);
  const [showPresets, setShowPresets] = useState(false);
  const [hoveredStep, setHoveredStep] = useState<{
    step: number; value: number; x: number; y: number
  } | null>(null);

  // Line-draw mode state (persists across renders via ref)
  const dragStartRef = useRef<{ step: number; value: number } | null>(null);
  const isLineModeRef = useRef(false);

  const macroLabel = label || MACRO_TYPE_NAMES[macroType] || `Macro ${macroType}`;
  const presets = MACRO_PRESETS[macroType] ?? [];
  const isArpMacro = macroType === FurnaceMacroType.ARP && bipolar;

  // Calculate step width so all steps are visible
  const stepWidth = Math.max(8, Math.min(20, 400 / Math.max(macro.data.length, 1)));
  const canvasWidth = Math.max(400, macro.data.length * stepWidth);

  // ── Canvas drawing ──────────────────────────────────────────────────────────

  const drawMacro = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width  = canvasWidth * dpr;
    canvas.height = height * dpr;
    canvas.style.width  = `${canvasWidth}px`;
    canvas.style.height = `${height}px`;
    ctx.scale(dpr, dpr);

    const w = canvasWidth;
    const h = height;
    const range = maxValue - minValue;

    // Background
    clearPlot(ctx, w, h, 'var(--color-bg-secondary)');

    // Horizontal grid lines (4 divisions)
    ctx.strokeStyle = plotGrid('var(--color-border)');
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = (h / 4) * i;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    // Zero line for bipolar macros
    if (bipolar && minValue < 0) {
      const zeroY = h * (maxValue / range);
      ctx.strokeStyle = plotGrid('var(--color-border-light)');
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, zeroY); ctx.lineTo(w, zeroY); ctx.stroke();
    }

    // ARP note reference lines (musical intervals)
    if (isArpMacro) {
      ctx.setLineDash([3, 6]);
      ARP_NOTE_REFS.forEach(ref => {
        if (ref.value < minValue || ref.value > maxValue) return;
        const y = h - ((ref.value - minValue) / range) * h;
        ctx.strokeStyle = withAlpha(plotInk(ref.color, 2), ref.alpha);
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
        // Label at left edge
        ctx.fillStyle = withAlpha(plotInk(ref.color, 2), ref.alpha);
        ctx.font = '8px monospace';
        ctx.fillText(ref.label, 3, y - 1);
      });
      ctx.setLineDash([]);
    }

    // Vertical grid (every 4 steps)
    ctx.strokeStyle = plotGrid('var(--color-border)');
    ctx.lineWidth = 1;
    for (let i = 0; i < macro.data.length; i += 4) {
      const x = (i / macro.data.length) * w;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }

    // Loop region shading
    if (macro.loop >= 0 && macro.loop < macro.data.length) {
      const loopX = (macro.loop / macro.data.length) * w;
      const releaseX = macro.release >= 0 ? (macro.release / macro.data.length) * w : w;
      ctx.fillStyle = withAlpha(plotInk('var(--color-accent-highlight)', 1), 0.10);
      ctx.fillRect(loopX, 0, releaseX - loopX, h);
    }

    // Value bars
    const barWidth = w / macro.data.length;
    macro.data.forEach((value, i) => {
      const x = i * barWidth;
      const normalizedValue = (value - minValue) / range;
      const barHeight = normalizedValue * h;
      const y = h - barHeight;

      const isHovered = hoveredStep?.step === i;
      ctx.fillStyle   = isHovered ? plotInk('var(--color-text)', 1) : plotInk(color);
      ctx.strokeStyle = withAlpha(plotInk('var(--color-text)'), isHovered ? 0.4 : 0.15);
      ctx.lineWidth = 1;
      ctx.fillRect(x + 1, y, barWidth - 2, barHeight);
      ctx.strokeRect(x + 1, y, barWidth - 2, barHeight);
    });

    // Loop point marker
    if (macro.loop >= 0 && macro.loop < macro.data.length) {
      const loopX = (macro.loop / macro.data.length) * w;
      ctx.strokeStyle = plotInk('var(--color-accent-highlight)', 1);
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(loopX, 0); ctx.lineTo(loopX, h); ctx.stroke();
      // Arrow pointing down
      ctx.fillStyle = plotInk('var(--color-accent-highlight)', 1);
      ctx.beginPath();
      ctx.moveTo(loopX - 6, 10); ctx.lineTo(loopX, 0); ctx.lineTo(loopX + 6, 10);
      ctx.closePath(); ctx.fill();
    }

    // Release point marker
    if (macro.release >= 0 && macro.release < macro.data.length) {
      const releaseX = (macro.release / macro.data.length) * w;
      ctx.strokeStyle = plotInk('var(--color-error)', 3);
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(releaseX, 0); ctx.lineTo(releaseX, h); ctx.stroke();
      // Square marker
      ctx.fillStyle = plotInk('var(--color-error)', 3);
      ctx.fillRect(releaseX - 5, 5, 10, 10);
    }

    // Playback cursor (yellow diamond + line)
    if (typeof playbackPosition === 'number' && playbackPosition >= 0 && playbackPosition < macro.data.length) {
      const px = ((playbackPosition + 0.5) / macro.data.length) * w;
      ctx.strokeStyle = plotInk('var(--color-warning)', 2);
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, h); ctx.stroke();
      ctx.fillStyle = plotInk('var(--color-warning)', 2);
      ctx.beginPath();
      ctx.moveTo(px, 4);
      ctx.lineTo(px - 5, 14);
      ctx.lineTo(px, 24);
      ctx.lineTo(px + 5, 14);
      ctx.closePath(); ctx.fill();
    }
  }, [macro, minValue, maxValue, color, bipolar, isArpMacro, canvasWidth, height, hoveredStep, playbackPosition, themeRevision]);

  useEffect(() => { drawMacro(); }, [drawMacro]);

  // ── Mouse coordinate helpers ────────────────────────────────────────────────

  const getStepFromMouse = (e: React.MouseEvent): { step: number; value: number } => {
    const canvas = canvasRef.current;
    if (!canvas) return { step: 0, value: 0 };
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const step  = Math.max(0, Math.min(macro.data.length - 1, Math.floor((x / rect.width) * macro.data.length)));
    const range = maxValue - minValue;
    const value = Math.max(minValue, Math.min(maxValue, Math.round(minValue + (1 - y / rect.height) * range)));
    return { step, value };
  };

  // Fill values along a straight line between two step positions
  const applyLine = useCallback((
    startStep: number, startVal: number,
    endStep:   number, endVal:   number,
  ) => {
    const newData = [...macro.data];
    const lo = Math.min(startStep, endStep);
    const hi = Math.max(startStep, endStep);
    for (let s = lo; s <= hi; s++) {
      const t = hi === lo ? 0 : (s - lo) / (hi - lo);
      const v = startStep <= endStep
        ? startVal + (endVal - startVal) * t
        : endVal   + (startVal - endVal) * (1 - t);
      newData[s] = Math.max(minValue, Math.min(maxValue, Math.round(v)));
    }
    onChange({ ...macro, data: newData });
  }, [macro, minValue, maxValue, onChange]);

  // ── Mouse event handlers ────────────────────────────────────────────────────

  const handlePointerDown = (e: React.PointerEvent) => {
    // Mode: set loop/release point
    if (isSettingLoop || isSettingRelease) {
      const { step } = getStepFromMouse(e);
      if (isSettingLoop) {
        onChange({ ...macro, loop: step });
        setIsSettingLoop(false);
      } else {
        onChange({ ...macro, release: step });
        setIsSettingRelease(false);
      }
      return;
    }

    setIsDragging(true);
    const { step, value } = getStepFromMouse(e);
    dragStartRef.current = { step, value };
    isLineModeRef.current = e.shiftKey;

    // In normal mode, paint the first step immediately
    if (!e.shiftKey) {
      const newData = [...macro.data];
      newData[step] = value;
      onChange({ ...macro, data: newData });
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const { step, value } = getStepFromMouse(e);

    // Always update hover tooltip
    const canvas = canvasRef.current;
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      const currentValue = macro.data[step] ?? value;
      setHoveredStep({
        step,
        value: currentValue,
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      });
    }

    if (!isDragging) return;

    if (isLineModeRef.current && dragStartRef.current) {
      // Line-draw: interpolate from drag start to current
      applyLine(dragStartRef.current.step, dragStartRef.current.value, step, value);
    } else {
      // Normal paint mode
      const newData = [...macro.data];
      newData[step] = value;
      onChange({ ...macro, data: newData });
    }
  };

  const handlePointerUp = () => {
    setIsDragging(false);
    dragStartRef.current = null;
  };

  const handlePointerLeave = () => {
    setIsDragging(false);
    setHoveredStep(null);
  };

  // ── Length controls ─────────────────────────────────────────────────────────

  const addStep = () => {
    if (macro.data.length >= maxSteps) return;
    onChange({ ...macro, data: [...macro.data, macro.data[macro.data.length - 1] ?? 0] });
  };

  const removeStep = () => {
    if (macro.data.length <= 1) return;
    const newData    = macro.data.slice(0, -1);
    const newLoop    = macro.loop    >= newData.length ? newData.length - 1 : macro.loop;
    const newRelease = macro.release >= newData.length ? newData.length - 1 : macro.release;
    onChange({ ...macro, data: newData, loop: newLoop, release: newRelease });
  };

  // Reset and presets write steps, so an ADSR or LFO macro becomes a sequence.
  const asSequence = (macro.open ?? 0) & ~MACRO_OPEN_KIND;

  const resetMacro = () => {
    onChange({
      ...macro,
      data: Array(macro.data.length).fill(bipolar ? 0 : minValue),
      loop: -1,
      release: -1,
      open: asSequence,
    });
  };

  const applyPreset = (preset: MacroPreset) => {
    onChange({
      ...macro,
      data:    [...preset.data],
      loop:    preset.loop    ?? -1,
      release: preset.release ?? -1,
      open:    asSequence,
    });
    setShowPresets(false);
  };

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div className="bg-dark-bgSecondary rounded-lg border border-dark-border overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 bg-dark-bg border-b border-dark-border">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs font-bold text-text-primary uppercase tracking-wider">
            {macroLabel}
          </span>
          <span className="text-[10px] text-text-muted font-mono">
            {macro.data.length} steps
          </span>
          {isArpMacro && (
            <span className="text-[9px] text-accent-highlight/70 font-mono hidden sm:inline">
              shift+drag = line
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {/* Speed */}
          {allowSpeed && <label className="flex items-center gap-1 text-[10px] text-text-muted mr-1">
            <span>Speed:</span>
            <input
              type="number" min={1} max={16}
              value={macro.speed ?? 1}
              onChange={(e) => onChange({ ...macro, speed: parseInt(e.target.value) || 1 })}
              className="w-8 bg-dark-bg border border-dark-border rounded px-1 py-0.5 text-text-primary text-[10px] font-mono"
            />
          </label>}

          {/* Delay: ticks before the macro starts (Furnace DivInstrumentMacro.delay, uint8). Drivers that drop speed drop it too. */}
          {allowSpeed && <label className="flex items-center gap-1 text-[10px] text-text-muted mr-1" title="Ticks to wait before the macro starts">
            <span>Delay:</span>
            <input
              type="number" min={0} max={255}
              value={macro.delay ?? 0}
              onChange={(e) => onChange({ ...macro, delay: Math.min(255, Math.max(0, parseInt(e.target.value) || 0)) })}
              className="w-10 bg-dark-bg border border-dark-border rounded px-1 py-0.5 text-text-primary text-[10px] font-mono"
            />
          </label>}

          {/* Step count */}
          <Button variant="ghost" size="sm" onClick={removeStep}
            className="p-1 text-text-muted hover:text-text-primary hover:bg-dark-border/50 rounded"
            title="Remove step">
            <Minus size={12} />
          </Button>
          <Button variant="ghost" size="sm" onClick={addStep}
            className="p-1 text-text-muted hover:text-text-primary hover:bg-dark-border/50 rounded"
            title="Add step">
            <Plus size={12} />
          </Button>

          {/* Loop */}
          <Button variant="ghost" size="sm" data-ui="button" aria-pressed={isSettingLoop}
            onClick={() => { setIsSettingLoop(!isSettingLoop); setIsSettingRelease(false); }}
            className={`p-1 rounded transition-colors ${
              isSettingLoop ? 'bg-accent-highlight text-text-inverse' : 'text-accent-highlight hover:bg-accent-highlight/20'
            }`}
            title={isSettingLoop ? 'Click canvas to set loop point' : 'Set loop point'}>
            <Repeat size={12} />
          </Button>

          {/* Release */}
          {allowRelease && <Button variant="danger" size="sm"
            onClick={() => { setIsSettingRelease(!isSettingRelease); setIsSettingLoop(false); }}
            className={`p-1 rounded transition-colors ${
              isSettingRelease ? 'bg-accent-error text-text-inverse' : 'text-accent-error hover:bg-accent-error/20'
            }`}
            title={isSettingRelease ? 'Click canvas to set release point' : 'Set release point'}>
            <Flag size={12} />
          </Button>}

          {/* Preset patterns */}
          {presets.length > 0 && (
            <div className="relative">
              <Button variant="ghost" size="sm"
                onClick={() => setShowPresets(!showPresets)}
                className={`p-1 rounded transition-colors ${
                  showPresets
                    ? 'bg-accent-warning/30 text-accent-warning'
                    : 'text-accent-warning hover:bg-accent-warning/20'
                }`}
                title="Preset patterns">
                <Zap size={12} />
              </Button>
              {showPresets && (
                <div className="absolute top-full right-0 mt-1 bg-dark-bg border border-dark-border rounded-lg shadow-xl z-30 min-w-[130px]">
                  <div className="px-2 py-1 text-[9px] text-text-muted font-mono uppercase border-b border-dark-border">
                    Patterns
                  </div>
                  {presets.map((preset, i) => (
                    <Button variant="default" size="sm"
                      key={i}
                      onClick={() => applyPreset(preset)}
                      className="w-full px-3 py-1.5 text-left text-[10px] font-mono text-text-primary hover:bg-dark-bgSecondary flex items-center justify-between gap-4">
                      <span>{preset.name}</span>
                      <span className="text-text-muted text-[9px]">{preset.data.length}st</span>
                    </Button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Reset */}
          <Button variant="ghost" size="sm" onClick={resetMacro}
            className="p-1 text-text-muted hover:text-text-primary hover:bg-dark-border/50 rounded"
            title="Reset macro">
            <RotateCcw size={12} />
          </Button>
        </div>
      </div>

      {/* Canvas area */}
      <div
        ref={containerRef}
        className="relative overflow-x-auto"
        style={{ height: height + 20 }}
      >
        <canvas
          ref={canvasRef}
          style={{ display: 'block', touchAction: 'none' }}
          className={`${
            isSettingLoop || isSettingRelease ? 'cursor-crosshair' : 'cursor-pointer'
          }`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onMouseLeave={handlePointerLeave}
        />

        {/* Hover tooltip */}
        {hoveredStep && (
          <div
            className="absolute pointer-events-none z-20 bg-dark-bg/95 border border-dark-border rounded px-2 py-1 text-[10px] font-mono text-text-primary shadow-lg"
            style={{
              left:       Math.min(hoveredStep.x + 10, canvasWidth - 110),
              top:        Math.max(4, hoveredStep.y - 30),
              whiteSpace: 'nowrap',
            }}
          >
            <span className="text-text-muted mr-1">#{hoveredStep.step}:</span>
            {formatMacroValue(hoveredStep.value, macroType, valueNames)}
          </div>
        )}

        {/* Bottom info bar */}
        <div className="absolute bottom-0 left-0 right-0 flex items-center gap-4 px-2 py-0.5 bg-dark-bg/80 text-[9px] font-mono">
          {macro.loop >= 0 ? (
            <Button variant="ghost" size="sm"
              onClick={() => onChange({ ...macro, loop: -1 })}
              className="flex items-center gap-1 text-accent-highlight hover:text-accent-highlight/80">
              <Repeat size={9} /> Loop@{macro.loop}
              <span className="text-text-muted ml-0.5">×</span>
            </Button>
          ) : (
            <span className="text-text-muted">No loop</span>
          )}

          {macro.release >= 0 ? (
            <Button variant="ghost" size="sm"
              onClick={() => onChange({ ...macro, release: -1 })}
              className="flex items-center gap-1 text-accent-error hover:text-accent-error/80">
              <Flag size={9} /> Release@{macro.release}
              <span className="text-text-muted ml-0.5">×</span>
            </Button>
          ) : allowRelease ? (
            <span className="text-text-muted">No release</span>
          ) : null}

          {typeof playbackPosition === 'number' && (
            <span className="text-accent-warning ml-auto">▶ {playbackPosition}</span>
          )}
        </div>
      </div>
    </div>
  );
};

// ── MacroListEditor ────────────────────────────────────────────────────────────

export const MacroListEditor: React.FC<MacroListEditorProps> = ({
  macros,
  onChange,
  playbackPositions,
  labels,
  ranges,
  valueNames,
  maxSteps,
  allowRelease,
  allowSpeed,
  note,
  types,
  hideTypes,
}) => {
  const typeNames = labels ?? MACRO_TYPE_NAMES;
  const [showAddMenu, setShowAddMenu] = useState(false);

  const getMacroRange = (macroType: number): MacroRange => {
    const override = ranges?.[macroType];
    if (override) return override;
    switch (macroType) {
      case FurnaceMacroType.VOL:   return { min: 0,    max: 15,  bipolar: false };
      case FurnaceMacroType.ARP:   return { min: -12,  max: 12,  bipolar: true  };
      case FurnaceMacroType.DUTY:  return { min: 0,    max: 3,   bipolar: false };
      case FurnaceMacroType.WAVE:  return { min: 0,    max: 255, bipolar: false };
      case FurnaceMacroType.PITCH: return { min: -128, max: 127, bipolar: true  };
      case FurnaceMacroType.ALG:   return { min: 0,    max: 7,   bipolar: false };
      case FurnaceMacroType.FB:    return { min: 0,    max: 7,   bipolar: false };
      default:                     return { min: 0,    max: 15,  bipolar: false };
    }
  };

  const getMacroColor = (macroType: number): string => {
    const colors: Record<number, string> = {
      [FurnaceMacroType.VOL]:   'var(--color-success)',
      [FurnaceMacroType.ARP]:   'var(--color-deck-a)',
      [FurnaceMacroType.DUTY]:  'var(--color-warning)',
      [FurnaceMacroType.WAVE]:  'var(--color-deck-c)',
      [FurnaceMacroType.PITCH]: 'var(--color-deck-b)',
    };
    return colors[macroType] ?? 'var(--color-accent)';
  };

  const addMacro = (type: number) => {
    const range = getMacroRange(type);
    const newMacro: FurnaceMacro = {
      type,
      data:    Array(Math.min(16, maxSteps?.[type] ?? 16)).fill(range.bipolar ? 0 : range.min),
      loop:    -1,
      release: -1,
      mode:    0,
      speed:   1,
    };
    onChange([...macros, newMacro]);
    setShowAddMenu(false);
  };

  const removeMacro = (index: number) => {
    onChange(macros.filter((_, i) => i !== index));
  };

  const updateMacro = (index: number, updated: FurnaceMacro) => {
    const newMacros = [...macros];
    newMacros[index] = updated;
    onChange(newMacros);
  };

  // Types not yet added. No Furnace chip reads macros 20 and 21 (ex9 and ex10 in the engine).
  const availableTypes = Object.entries(typeNames)
    .filter(([typeNum]) => parseInt(typeNum) !== FurnaceMacroType.FMS2 && parseInt(typeNum) !== FurnaceMacroType.AMS2)
    .filter(([typeNum]) => macroTypeShown(parseInt(typeNum), types, hideTypes))
    .filter(([typeNum]) => !macros.some(m => macroCode(m) === parseInt(typeNum)))
    .map(([typeNum, name]) => ({ type: parseInt(typeNum), name }));

  return (
    <div className="flex flex-col gap-2">
      {note && <p className="text-[10px] font-mono text-text-muted">{note}</p>}
      {/* Macros — side by side grid, always visible */}
      <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
        {shownMacroIndices(macros, types, hideTypes).map((index) => { const macro = macros[index]; return (
          <div key={index} className="border border-dark-border rounded-lg overflow-hidden flex flex-col">
            {/* Header */}
            <div className="flex items-center justify-between px-2 py-1 bg-dark-bg select-none">
              <div className="flex items-center gap-1.5">
                <div
                  className="w-2.5 h-2.5 rounded-sm flex-shrink-0"
                  style={{ backgroundColor: getMacroColor(macroCode(macro)) }}
                />
                <span className="font-mono text-[10px] font-bold text-text-primary">
                  {typeNames[macroCode(macro)] || MACRO_TYPE_NAMES[macroCode(macro)] || `Macro ${macroCode(macro)}`}
                </span>
                {typeof playbackPositions?.[macroCode(macro)] === 'number' && (
                  <span className="text-[9px] text-accent-warning">▶ {playbackPositions[macroCode(macro)]}</span>
                )}
              </div>
              <Button variant="ghost" size="sm"
                onClick={() => removeMacro(index)}
                className="text-accent-error hover:text-text-primary text-xs px-1 hover:bg-accent-error/10 rounded"
                aria-label="Remove macro"
              >
                ×
              </Button>
            </div>

            {/* Always-visible editor */}
            <MacroEditor
              macro={macro}
              macroType={macroCode(macro)}
              onChange={(m) => updateMacro(index, m)}
              minValue={getMacroRange(macroCode(macro)).min}
              maxValue={getMacroRange(macroCode(macro)).max}
              bipolar={getMacroRange(macroCode(macro)).bipolar}
              valueNames={valueNames?.[macroCode(macro)]}
              maxSteps={maxSteps?.[macroCode(macro)]}
              allowRelease={allowRelease}
              allowSpeed={allowSpeed}
              color={getMacroColor(macroCode(macro))}
              height={50}
              playbackPosition={playbackPositions?.[macroCode(macro)]}
            />
          </div>
        ); })}
      </div>

      {/* Add macro — click-toggle dropdown */}
      {availableTypes.length > 0 && (
        <div className="relative">
          <Button variant="default" size="sm" data-ui="button"
            onClick={() => setShowAddMenu(!showAddMenu)}
            className={`w-full py-1.5 border border-dashed rounded-lg text-xs font-mono flex items-center justify-center gap-2 transition-colors ${
              showAddMenu
                ? 'border-accent text-text-primary bg-dark-bgSecondary'
                : 'border-dark-border text-text-muted hover:text-text-primary hover:border-accent'
            }`}
          >
            <Plus size={14} />
            Add Macro
          </Button>
          {showAddMenu && (
            <div className="absolute top-full left-0 right-0 mt-1 bg-dark-bg border border-dark-border rounded-lg shadow-xl z-10 max-h-52 overflow-y-auto">
              {availableTypes.map(({ type, name }) => (
                <Button variant="default" size="sm"
                  key={type}
                  onClick={() => addMacro(type)}
                  className="w-full px-3 py-2 text-left text-xs font-mono text-text-primary hover:bg-dark-bgSecondary flex items-center gap-2"
                >
                  <div
                    className="w-2 h-2 rounded-sm flex-shrink-0"
                    style={{ backgroundColor: getMacroColor(type) }}
                  />
                  {name}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default MacroEditor;
