/**
 * MAMEMacroEditor - Furnace-style macro editor for MAME chip synths
 *
 * Allows editing of tracker-style macros:
 * - Volume envelope
 * - Arpeggio sequence
 * - Pitch offset
 * - Duty cycle / noise mode
 * - Wavetable select
 * - Panning
 *
 * Features:
 * - Canvas-based step editor
 * - Loop point markers
 * - Release point markers
 * - Preset generators
 */

import React, { useRef, useEffect, useState, useCallback, useMemo } from 'react';
import { Trash2, ChevronDown } from 'lucide-react';
import { getToneEngine } from '@engine/ToneEngine';
import { MacroType } from '@engine/mame/MAMEMacroTypes';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
import { resolveColor, withAlpha } from '@components/ui/controlColor';
import { useThemeRevision } from '@hooks/useThemeRevision';

import { Button } from '../../ui/Button';
// ============================================================================
// TYPES
// ============================================================================

export interface MacroData {
  type: MacroType;
  data: number[];
  loop: number;      // Loop point index (-1 = no loop)
  release: number;   // Release point index (-1 = no release)
}

interface MacroEditorProps {
  macro: MacroData;
  onChange: (macro: MacroData) => void;
  label: string;
  min?: number;
  max?: number;
  signed?: boolean;
  color?: string;
  height?: number;
}

interface MAMEMacroEditorProps {
  instrumentId: number;
  macros: MacroData[];
  onChange: (macros: MacroData[]) => void;
  chipCapabilities?: {
    hasWavetable?: boolean;
    hasFM?: boolean;
    hasNoise?: boolean;
    hasPanning?: boolean;
  };
}

// ============================================================================
// MACRO TYPE METADATA
// ============================================================================

const MACRO_TYPE_INFO: Record<number, {
  label: string;
  min: number;
  max: number;
  signed: boolean;
  color: string;
  description: string;
}> = {
  [MacroType.VOLUME]: {
    label: 'Volume',
    min: 0, max: 127, signed: false,
    color: 'var(--color-success)',
    description: 'Volume envelope (0-127)',
  },
  [MacroType.ARPEGGIO]: {
    label: 'Arpeggio',
    min: -24, max: 24, signed: true,
    color: 'var(--color-error)',
    description: 'Semitone offset (-24 to +24)',
  },
  [MacroType.DUTY]: {
    label: 'Duty/Wave',
    min: 0, max: 7, signed: false,
    color: 'var(--color-warning)',
    description: 'Duty cycle or wave mode',
  },
  [MacroType.WAVETABLE]: {
    label: 'Wavetable',
    min: 0, max: 63, signed: false,
    color: 'var(--color-accent)',
    description: 'Wavetable index select',
  },
  [MacroType.PITCH]: {
    label: 'Pitch',
    min: -128, max: 127, signed: true,
    color: 'var(--color-accent-secondary)',
    description: 'Fine pitch offset (cents)',
  },
  [MacroType.PANNING]: {
    label: 'Panning',
    min: -127, max: 127, signed: true,
    color: 'var(--color-warning)',
    description: 'Left/Right panning',
  },
  [MacroType.PHASE_RESET]: {
    label: 'Phase Reset',
    min: 0, max: 1, signed: false,
    color: 'var(--color-error)',
    description: 'Trigger phase reset (0/1)',
  },
  [MacroType.ALG]: {
    label: 'Algorithm',
    min: 0, max: 7, signed: false,
    color: 'var(--color-accent-highlight)',
    description: 'FM algorithm select',
  },
  [MacroType.FB]: {
    label: 'Feedback',
    min: 0, max: 7, signed: false,
    color: 'var(--color-accent-highlight)',
    description: 'FM feedback amount',
  },
};

// ============================================================================
// MACRO PRESETS
// ============================================================================

const MACRO_PRESETS: Record<string, { name: string; data: number[]; loop?: number }> = {
  // Volume presets
  'vol-sustain': { name: 'Sustain', data: [127], loop: 0 },
  'vol-decay': { name: 'Decay', data: [127, 100, 80, 64, 50, 40, 32, 25, 20, 15, 10, 5, 0] },
  'vol-pluck': { name: 'Pluck', data: [127, 80, 50, 30, 15, 5, 0] },
  'vol-swell': { name: 'Swell', data: [0, 10, 25, 45, 70, 100, 127], loop: 6 },
  'vol-tremolo': { name: 'Tremolo', data: [127, 100, 80, 100, 127, 100, 80, 100], loop: 0 },

  // Arpeggio presets
  'arp-maj': { name: 'Major', data: [0, 4, 7], loop: 0 },
  'arp-min': { name: 'Minor', data: [0, 3, 7], loop: 0 },
  'arp-oct': { name: 'Octave', data: [0, 12], loop: 0 },
  'arp-5th': { name: 'Fifth', data: [0, 7], loop: 0 },
  'arp-dim': { name: 'Dim', data: [0, 3, 6], loop: 0 },

  // Pitch presets
  'pitch-vibrato': { name: 'Vibrato', data: [0, 5, 10, 5, 0, -5, -10, -5], loop: 0 },
  'pitch-wobble': { name: 'Wobble', data: [0, 15, 0, -15], loop: 0 },
  'pitch-slide-up': { name: 'Slide Up', data: [0, 5, 10, 15, 20, 25, 30] },
  'pitch-slide-dn': { name: 'Slide Down', data: [0, -5, -10, -15, -20, -25, -30] },

  // Duty presets
  'duty-cycle': { name: 'Cycle', data: [0, 1, 2, 3], loop: 0 },
  'duty-pulse': { name: 'Pulse', data: [0, 1, 0, 1, 2, 1], loop: 0 },
};

// ============================================================================
// SINGLE MACRO EDITOR COMPONENT
// ============================================================================

function SingleMacroEditor({
  macro,
  onChange,
  label,
  min = 0,
  max = 127,
  signed = false,
  color = '#00d4aa',
  height = 80,
}: MacroEditorProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [selectedStep, setSelectedStep] = useState<number | null>(null);

  const { accent: effectiveColor } = useInstrumentColors(color);
  const themeRevision = useThemeRevision(); // re-draw on a theme or mode switch
  const bgColor = resolveColor('var(--color-bg-secondary)');
  const gridColor = resolveColor('var(--color-border)');
  const textColor = resolveColor('var(--color-text-muted)');

  const data = macro.data.length > 0 ? macro.data : [signed ? 0 : Math.floor(max / 2)];
  const length = data.length;

  // Draw the macro editor
  const drawMacro = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const logicalWidth = Math.max(200, length * 12);
    const logicalHeight = height;

    canvas.width = logicalWidth * dpr;
    canvas.height = logicalHeight * dpr;
    canvas.style.width = logicalWidth + 'px';
    canvas.style.height = logicalHeight + 'px';
    ctx.scale(dpr, dpr);

    const w = logicalWidth;
    const h = logicalHeight;
    const pad = 2;
    const stepWidth = (w - pad * 2) / Math.max(1, length);
    const range = max - min;
    // Background
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, w, h);

    // Grid lines
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;

    // Horizontal grid (5 lines)
    for (let i = 0; i <= 4; i++) {
      const y = pad + ((h - pad * 2) * i) / 4;
      ctx.beginPath();
      ctx.moveTo(pad, y);
      ctx.lineTo(w - pad, y);
      ctx.stroke();
    }

    // Zero line for signed values
    if (signed) {
      ctx.strokeStyle = resolveColor('var(--color-border-light)');
      ctx.beginPath();
      ctx.moveTo(pad, h / 2);
      ctx.lineTo(w - pad, h / 2);
      ctx.stroke();
    }

    // Loop point marker
    if (macro.loop >= 0 && macro.loop < length) {
      const loopX = pad + macro.loop * stepWidth;
      ctx.fillStyle = withAlpha(resolveColor('var(--color-success)'), 0.3);
      ctx.fillRect(loopX, 0, w - loopX, h);
      ctx.strokeStyle = resolveColor('var(--color-success)');
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(loopX, 0);
      ctx.lineTo(loopX, h);
      ctx.stroke();
    }

    // Release point marker
    if (macro.release >= 0 && macro.release < length) {
      const relX = pad + macro.release * stepWidth;
      ctx.strokeStyle = resolveColor('var(--color-warning)');
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(relX, 0);
      ctx.lineTo(relX, h);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Draw bars
    for (let i = 0; i < length; i++) {
      const x = pad + i * stepWidth;
      const val = data[i];
      const normalizedVal = (val - min) / range;
      const barH = normalizedVal * (h - pad * 2);

      if (signed) {
        // Signed: draw from center
        const centerY = h / 2;
        const barTop = val >= 0 ? centerY - (normalizedVal - 0.5) * (h - pad * 2) : centerY;
        const barHeight = Math.abs(val) / (max - min) * (h - pad * 2);

        ctx.fillStyle = selectedStep === i ? resolveColor('var(--color-text)') : effectiveColor;
        ctx.fillRect(x + 1, barTop, stepWidth - 2, barHeight);
      } else {
        // Unsigned: draw from bottom
        ctx.fillStyle = selectedStep === i ? resolveColor('var(--color-text)') : effectiveColor;
        ctx.fillRect(x + 1, h - pad - barH, stepWidth - 2, barH);
      }

      // Step number (every 8 steps)
      if (i % 8 === 0) {
        ctx.fillStyle = textColor;
        ctx.font = '8px monospace';
        ctx.fillText(String(i), x + 2, h - 2);
      }
    }
  }, [data, length, height, min, max, signed, macro.loop, macro.release, selectedStep, effectiveColor, bgColor, gridColor, textColor, themeRevision]);

  useEffect(() => {
    drawMacro();
  }, [drawMacro]);

  // Handle mouse events
  const getStepFromEvent = useCallback((e: React.MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const stepWidth = rect.width / length;
    return Math.floor(x / stepWidth);
  }, [length]);

  const getValueFromEvent = useCallback((e: React.MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return 0;

    const rect = canvas.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const normalizedY = 1 - y / rect.height;
    const range = max - min;
    return Math.round(min + normalizedY * range);
  }, [min, max]);

  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    const step = getStepFromEvent(e);
    const value = getValueFromEvent(e);
    if (step === null || step < 0 || step >= length) return;

    setIsDragging(true);
    setSelectedStep(step);

    const newData = [...data];
    newData[step] = Math.max(min, Math.min(max, value));
    onChange({ ...macro, data: newData });
  }, [getStepFromEvent, getValueFromEvent, data, length, min, max, onChange, macro]);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    if (!isDragging) return;

    const step = getStepFromEvent(e);
    const value = getValueFromEvent(e);
    if (step === null || step < 0 || step >= length) return;

    setSelectedStep(step);
    const newData = [...data];
    newData[step] = Math.max(min, Math.min(max, value));
    onChange({ ...macro, data: newData });
  }, [isDragging, getStepFromEvent, getValueFromEvent, data, length, min, max, onChange, macro]);

  const handlePointerUp = useCallback(() => {
    setIsDragging(false);
    setSelectedStep(null);
  }, []);

  // Length controls
  const addStep = useCallback(() => {
    const newData = [...data, data[data.length - 1] || 0];
    onChange({ ...macro, data: newData });
  }, [data, onChange, macro]);

  const removeStep = useCallback(() => {
    if (data.length <= 1) return;
    const newData = data.slice(0, -1);
    const newLoop = macro.loop >= newData.length ? newData.length - 1 : macro.loop;
    const newRelease = macro.release >= newData.length ? -1 : macro.release;
    onChange({ ...macro, data: newData, loop: newLoop, release: newRelease });
  }, [data, onChange, macro]);

  const clearMacro = useCallback(() => {
    const defaultVal = signed ? 0 : Math.floor(max / 2);
    onChange({ ...macro, data: [defaultVal], loop: -1, release: -1 });
  }, [onChange, macro, signed, max]);

  const setLoopPoint = useCallback(() => {
    if (selectedStep !== null) {
      onChange({ ...macro, loop: macro.loop === selectedStep ? -1 : selectedStep });
    }
  }, [selectedStep, onChange, macro]);

  const setReleasePoint = useCallback(() => {
    if (selectedStep !== null) {
      onChange({ ...macro, release: macro.release === selectedStep ? -1 : selectedStep });
    }
  }, [selectedStep, onChange, macro]);

  return (
    <div className="flex flex-col gap-1">
      {/* Header */}
      <div className="flex items-center justify-between px-1">
        <span className="text-[10px] font-mono uppercase tracking-wider" style={{ color: effectiveColor }}>
          {label}
        </span>
        <div className="flex items-center gap-1">
          <span className="text-[9px] text-text-muted">{length} steps</span>
          <Button variant="default" size="sm"
            onClick={addStep}
            className="px-1 py-0.5 text-[9px] bg-dark-bgSecondary hover:bg-dark-border rounded"
            title="Add step"
          >+</Button>
          <Button variant="default" size="sm"
            onClick={removeStep}
            className="px-1 py-0.5 text-[9px] bg-dark-bgSecondary hover:bg-dark-border rounded"
            title="Remove step"
          >-</Button>
          <Button variant="ghost" size="sm"
            onClick={setLoopPoint}
            className="px-1 py-0.5 text-[9px] bg-accent-success/30 hover:bg-accent-success/30 rounded"
            title="Set loop point"
          >L</Button>
          <Button variant="ghost" size="sm"
            onClick={setReleasePoint}
            className="px-1 py-0.5 text-[9px] bg-accent-warning/30 hover:bg-accent-warning/30 rounded"
            title="Set release point"
          >R</Button>
          <Button variant="ghost" size="sm"
            onClick={clearMacro}
            className="px-1 py-0.5 text-[9px] bg-accent-error/30 hover:bg-accent-error/30 rounded"
            title="Clear"
          >
            <Trash2 size={10} />
          </Button>
        </div>
      </div>

      {/* Canvas */}
      <div className="relative overflow-x-auto">
        <canvas
          ref={canvasRef}
          className="cursor-crosshair rounded"
          style={{ touchAction: 'none' }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onMouseLeave={handlePointerUp}
        />
      </div>
    </div>
  );
}

// ============================================================================
// MAIN MACRO EDITOR COMPONENT
// ============================================================================

export function MAMEMacroEditor({
  instrumentId,
  macros,
  onChange,
  chipCapabilities = {},
}: MAMEMacroEditorProps) {
  const [presetMenuOpen, setPresetMenuOpen] = useState<number | null>(null);

  const { } = useInstrumentColors('#00d4aa');

  // Determine which macro types to show based on chip capabilities
  const availableMacroTypes = useMemo(() => {
    const types: MacroType[] = [MacroType.VOLUME, MacroType.ARPEGGIO, MacroType.PITCH];

    if (chipCapabilities.hasWavetable) {
      types.push(MacroType.WAVETABLE);
    }
    if (chipCapabilities.hasNoise) {
      types.push(MacroType.DUTY);
    }
    if (chipCapabilities.hasPanning) {
      types.push(MacroType.PANNING);
    }
    if (chipCapabilities.hasFM) {
      types.push(MacroType.ALG, MacroType.FB);
    }
    types.push(MacroType.PHASE_RESET);

    return types;
  }, [chipCapabilities]);

  // Get macro by type or create default
  const getMacro = useCallback((type: MacroType): MacroData => {
    const existing = macros.find(m => m.type === type);
    if (existing) return existing;

    const info = MACRO_TYPE_INFO[type];
    const defaultVal = info?.signed ? 0 : (info?.max || 127);
    return {
      type,
      data: [defaultVal],
      loop: -1,
      release: -1,
    };
  }, [macros]);

  // Update a specific macro
  const updateMacro = useCallback((type: MacroType, macro: MacroData) => {
    const newMacros = macros.filter(m => m.type !== type);
    newMacros.push(macro);
    onChange(newMacros);

    // Also update the synth instance
    const engine = getToneEngine();
    const synth = engine.getMAMEChipSynth(instrumentId);
    if (synth) {
      synth.setMacro({
        type: macro.type,
        data: macro.data,
        loop: macro.loop,
        release: macro.release,
      });
    }
  }, [macros, onChange, instrumentId]);

  // Apply a preset
  const applyPreset = useCallback((type: MacroType, presetKey: string) => {
    const preset = MACRO_PRESETS[presetKey];
    if (!preset) return;

    const macro = getMacro(type);
    updateMacro(type, {
      ...macro,
      data: [...preset.data],
      loop: preset.loop ?? -1,
    });
    setPresetMenuOpen(null);
  }, [getMacro, updateMacro]);

  // Get relevant presets for a macro type
  const getPresetsForType = useCallback((type: MacroType): string[] => {
    const prefix = type === MacroType.VOLUME ? 'vol-' :
                   type === MacroType.ARPEGGIO ? 'arp-' :
                   type === MacroType.PITCH ? 'pitch-' :
                   type === MacroType.DUTY ? 'duty-' : '';
    return Object.keys(MACRO_PRESETS).filter(k => k.startsWith(prefix));
  }, []);

  const panelBg = 'linear-gradient(180deg, var(--color-bg-secondary) 0%, var(--color-bg) 100%)';
  const borderColor = 'var(--color-border)';

  return (
    <div
      className="rounded-lg overflow-hidden"
      style={{ background: panelBg, border: `1px solid ${borderColor}` }}
    >
      {/* Header */}
      <div
        className="px-3 py-2 flex items-center justify-between border-b"
        style={{ borderColor }}
      >
        <span
          className="text-xs font-semibold uppercase tracking-wider"
          style={{ color: 'var(--color-text)'}}
        >
          Macros
        </span>
        <span className="text-[10px] text-text-muted">
          {macros.filter(m => m.data.length > 1).length} active
        </span>
      </div>

      {/* Macro Editors — side by side, always visible */}
      <div className="p-2 grid gap-2" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(180px, 1fr))` }}>
        {availableMacroTypes.map(type => {
          const info = MACRO_TYPE_INFO[type];
          if (!info) return null;

          const macro = getMacro(type);
          const isActive = macro.data.length > 1;
          const presets = getPresetsForType(type);

          return (
            <div
              key={type}
              className="rounded border flex flex-col"
              style={{ borderColor: isActive ? info.color + '40' : borderColor }}
            >
              {/* Macro Header */}
              <div className="px-2 py-1 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <div
                    className="w-2 h-2 rounded-full flex-shrink-0"
                    style={{ backgroundColor: isActive ? info.color: 'var(--color-text-muted)' }}
                  />
                  <span
                    className="text-[10px] font-medium"
                    style={{ color: 'var(--color-text)'}}
                  >
                    {info.label}
                  </span>
                </div>
                {/* Preset dropdown */}
                {presets.length > 0 && (
                  <div className="relative">
                    <Button variant="default" size="sm" data-ui="button"
                      onClick={() => setPresetMenuOpen(presetMenuOpen === type ? null : type)}
                      className="text-[9px] px-1.5 py-0.5 bg-dark-bgSecondary hover:bg-dark-border rounded flex items-center gap-0.5"
                    >
                      Presets
                      <ChevronDown size={8} />
                    </Button>
                    {presetMenuOpen === type && (
                      <div className="absolute top-full right-0 mt-1 bg-dark-bg border border-dark-border rounded shadow-lg z-10 min-w-[120px]">
                        {presets.map(key => (
                          <Button variant="default" size="sm"
                            key={key}
                            onClick={() => applyPreset(type, key)}
                            className="block w-full text-left px-3 py-1.5 text-[10px] hover:bg-dark-bgSecondary"
                          >
                            {MACRO_PRESETS[key].name}
                          </Button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Always-visible macro canvas */}
              <div className="px-1.5 pb-1.5">
                <SingleMacroEditor
                  macro={macro}
                  onChange={(newMacro) => updateMacro(type, newMacro)}
                  label={info.label}
                  min={info.min}
                  max={info.max}
                  signed={info.signed}
                  color={info.color}
                  height={50}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default MAMEMacroEditor;
