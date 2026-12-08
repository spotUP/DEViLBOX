/**
 * ArpeggioEditor - Advanced Arpeggio Editor for ChipSynth
 *
 * Features:
 * - Tracker-style 16-row grid editor
 * - 40+ presets organized by chip era
 * - Multiple playback modes (loop, ping-pong, one-shot, random)
 * - Per-step volume, gate, and effects
 * - Speed in Hz, ticks, or note divisions
 * - Swing/shuffle timing
 * - Real-time visualization
 */

import React, { useState, useCallback, useRef, useEffect } from 'react';
import {
  Zap,
  ChevronDown,
  Library,
  Play,
  RefreshCw,
  ArrowRightLeft,
  Shuffle,
  Settings2,
  Copy,
  Clipboard,
  Dice5,
} from 'lucide-react';
import { Knob } from '@components/controls/Knob';
import { ArpeggioGrid } from './arpeggio/ArpeggioGrid';
import { ArpeggioPresetBrowser } from './arpeggio/ArpeggioPresetBrowser';
import { ArpeggioVisualization } from './arpeggio/ArpeggioVisualization';
import { MiniKeyboard } from './arpeggio/MiniKeyboard';
import type { ArpeggioConfig, ArpeggioStep, ArpeggioMode, ArpeggioSpeedUnit } from '@typedefs/instrument';

import { Button } from '../ui/Button';
interface ArpeggioEditorProps {
  config: ArpeggioConfig;
  onChange: (config: ArpeggioConfig) => void;
  currentStep?: number;
  isPlaying?: boolean;
}

// Speed unit options
const SPEED_UNITS: { value: ArpeggioSpeedUnit; label: string; description: string }[] = [
  { value: 'hz', label: 'Hz', description: 'Frequency (steps/sec)' },
  { value: 'ticks', label: 'Ticks', description: 'Tracker ticks per step' },
  { value: 'division', label: 'Div', description: 'Note division' },
];

// Playback mode options
const PLAYBACK_MODES: { value: ArpeggioMode; label: string; icon: React.ReactNode }[] = [
  { value: 'loop', label: 'Loop', icon: <RefreshCw size={12} /> },
  { value: 'pingpong', label: 'Ping-Pong', icon: <ArrowRightLeft size={12} /> },
  { value: 'oneshot', label: 'One-Shot', icon: <Play size={12} /> },
  { value: 'random', label: 'Random', icon: <Shuffle size={12} /> },
];

// Division values for note-based speed - exported for reference
// eslint-disable-next-line react-refresh/only-export-components
export const DIVISIONS = [1, 2, 4, 8, 16, 32, 64];

// Helper: Convert legacy pattern to steps
const legacyPatternToSteps = (pattern?: number[]): ArpeggioStep[] => {
  if (!pattern || pattern.length === 0) {
    return [{ noteOffset: 0 }, { noteOffset: 4 }, { noteOffset: 7 }];
  }
  return pattern.map(offset => ({ noteOffset: offset }));
};

// Helper: Normalize config to ensure it has all required fields
const normalizeConfig = (config: Partial<ArpeggioConfig>): ArpeggioConfig => {
  const steps = config.steps?.length
    ? config.steps
    : legacyPatternToSteps(config.pattern);

  return {
    enabled: config.enabled ?? false,
    speed: config.speed ?? 15,
    speedUnit: config.speedUnit ?? 'hz',
    steps,
    mode: config.mode ?? 'loop',
    swing: config.swing ?? 0,
  };
};

export const ArpeggioEditor: React.FC<ArpeggioEditorProps> = ({
  config: rawConfig,
  onChange,
  currentStep = 0,
  isPlaying = false,
}) => {
  // Normalize config to ensure it has all fields
  const config = normalizeConfig(rawConfig);
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const [showPresetBrowser, setShowPresetBrowser] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [copiedSteps, setCopiedSteps] = useState<ArpeggioStep[] | null>(null);
  const [currentPresetName, setCurrentPresetName] = useState<string | null>(null);

  // Update config helper — uses configRef to avoid stale closures
  const updateConfig = useCallback((updates: Partial<ArpeggioConfig>) => {
    onChange({ ...configRef.current, ...updates });
    // Clear preset name if we're manually editing
    if (updates.steps) {
      setCurrentPresetName(null);
    }
  }, [onChange]);

  // Handle preset selection
  const handlePresetSelect = useCallback((presetConfig: ArpeggioConfig, presetName: string) => {
    onChange({ ...configRef.current, ...presetConfig });
    setCurrentPresetName(presetName);
  }, [onChange]);

  // Handle steps change
  const handleStepsChange = useCallback((steps: ArpeggioStep[]) => {
    updateConfig({ steps });
  }, [updateConfig]);

  // Copy/paste steps
  const handleCopySteps = useCallback(() => {
    setCopiedSteps([...config.steps]);
  }, [config.steps]);

  const handlePasteSteps = useCallback(() => {
    if (copiedSteps) {
      updateConfig({ steps: [...copiedSteps] });
    }
  }, [copiedSteps, updateConfig]);

  // Randomize pattern (scale-aware)
  const handleRandomize = useCallback(() => {
    const scaleOffsets = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16]; // Major scale + octave
    const numSteps = Math.floor(Math.random() * 8) + 3; // 3-10 steps
    const steps: ArpeggioStep[] = [];

    for (let i = 0; i < numSteps; i++) {
      const offset = scaleOffsets[Math.floor(Math.random() * scaleOffsets.length)];
      steps.push({
        noteOffset: Math.random() > 0.7 ? -offset : offset,
        volume: Math.random() > 0.8 ? Math.floor(Math.random() * 50 + 50) : undefined,
        gate: Math.random() > 0.9 ? Math.floor(Math.random() * 50 + 50) : undefined,
        effect: Math.random() > 0.95 ? 'accent' : undefined,
      });
    }

    updateConfig({ steps });
  }, [updateConfig]);

  // Speed control based on unit
  const getSpeedRange = (): { min: number; max: number } => {
    switch (config.speedUnit) {
      case 'hz': return { min: 1, max: 60 };
      case 'ticks': return { min: 1, max: 48 };
      case 'division': return { min: 1, max: 64 };
      default: return { min: 1, max: 60 };
    }
  };

  const formatSpeed = (value: number): string => {
    switch (config.speedUnit) {
      case 'hz': return `${Math.round(value)}Hz`;
      case 'ticks': return `${Math.round(value)}T`;
      case 'division': return `1/${Math.round(value)}`;
      default: return `${Math.round(value)}`;
    }
  };

  const { min: speedMin, max: speedMax } = getSpeedRange();

  return (
    <section className="bg-dark-bgSecondary rounded-xl p-4 border border-dark-border">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <div className="w-1 h-4 bg-accent-warning rounded-full" />
          <h3 className="text-sm font-bold text-text-primary uppercase tracking-wide">Arpeggio</h3>
          {currentPresetName && (
            <span className="text-[10px] text-accent-warning/70 ml-1">({currentPresetName})</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Advanced toggle */}
          <Button variant="ghost" size="sm" data-ui="button" aria-pressed={showAdvanced}
            onClick={() => setShowAdvanced(!showAdvanced)}
            className={`
              p-1.5 rounded-lg transition-colors
              ${showAdvanced
                ? 'bg-accent-primary/20 text-accent-primary'
                : 'text-text-muted hover:text-text-secondary'
              }
            `}
            title="Advanced options"
          >
            <Settings2 size={14} />
          </Button>

          {/* Enable Toggle */}
          <Button variant="default" size="sm"
            onClick={() => updateConfig({ enabled: !config.enabled })}
            className={`
              flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs uppercase transition-all
              ${config.enabled
                ? 'bg-accent-warning/20 text-accent-warning ring-1 ring-accent-warning'
                : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary'
              }
            `}
          >
            <Zap size={12} className={config.enabled ? 'animate-pulse' : ''} />
            {config.enabled ? 'ON' : 'OFF'}
          </Button>
        </div>
      </div>

      {/* Preset Selector */}
      <div className="mb-4">
        <Button variant="default" size="sm"
          onClick={() => setShowPresetBrowser(true)}
          className="w-full flex items-center justify-between px-3 py-2 bg-dark-bgTertiary rounded-lg text-sm text-text-primary hover:bg-dark-bgHover transition-colors"
        >
          <div className="flex items-center gap-2">
            <Library size={14} className="text-text-muted" />
            <span className="font-mono">
              {currentPresetName || 'Browse Presets...'}
            </span>
          </div>
          <ChevronDown size={16} className="text-text-muted" />
        </Button>
      </div>

      {/* Visualization */}
      <div className="mb-4">
        <ArpeggioVisualization
          steps={config.steps}
          currentStep={currentStep}
          isPlaying={isPlaying && config.enabled}
          mode={config.mode}
          height={60}
        />
      </div>

      {/* Pattern Grid */}
      <div className="mb-4">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[10px] text-text-muted uppercase">Pattern Steps</span>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm"
              onClick={handleCopySteps}
              className="p-1 text-text-muted hover:text-text-secondary transition-colors"
              title="Copy pattern"
            >
              <Copy size={12} />
            </Button>
            <Button variant="ghost" size="sm"
              onClick={handlePasteSteps}
              disabled={!copiedSteps}
              className={`p-1 transition-colors ${copiedSteps ? 'text-text-muted hover:text-text-secondary' : 'text-text-muted'}`}
              title="Paste pattern"
            >
              <Clipboard size={12} />
            </Button>
            <Button variant="ghost" size="sm"
              onClick={handleRandomize}
              className="p-1 text-text-muted hover:text-accent-secondary transition-colors"
              title="Randomize pattern"
            >
              <Dice5 size={12} />
            </Button>
          </div>
        </div>
        <ArpeggioGrid
          steps={config.steps}
          currentStep={currentStep}
          isPlaying={isPlaying && config.enabled}
          onChange={handleStepsChange}
          maxSteps={16}
        />
      </div>

      {/* Controls Row */}
      <div className="flex items-start gap-4 mb-4">
        {/* Speed Control */}
        <div className="flex-1">
          <div className="text-[10px] text-text-muted uppercase mb-2">Speed</div>
          <div className="flex items-center gap-2">
            <Knob
              value={config.speed}
              min={speedMin}
              max={speedMax}
              step={config.speedUnit === 'division' ? 1 : undefined}
              onChange={(v) => updateConfig({ speed: v })}
              tone="warning"
              formatValue={formatSpeed}
              size="sm"
            />

            {/* Speed unit selector */}
            <div className="flex flex-col gap-0.5">
              {SPEED_UNITS.map((unit) => (
                <Button variant="ghost" size="sm"
                  key={unit.value}
                  onClick={() => updateConfig({ speedUnit: unit.value, speed: speedMin })}
                  className={`
                    px-2 py-0.5 rounded text-[9px] uppercase transition-colors
                    ${config.speedUnit === unit.value
                      ? 'bg-accent-warning/20 text-accent-warning'
                      : 'text-text-muted hover:text-text-secondary'
                    }
                  `}
                  title={unit.description}
                >
                  {unit.label}
                </Button>
              ))}
            </div>
          </div>
        </div>

        {/* Mode Selection */}
        <div>
          <div className="text-[10px] text-text-muted uppercase mb-2">Mode</div>
          <div className="grid grid-cols-2 gap-1">
            {PLAYBACK_MODES.map((mode) => (
              <Button variant="default" size="sm" data-ui="button" aria-pressed={config.mode === mode.value}
                key={mode.value}
                onClick={() => updateConfig({ mode: mode.value })}
                className={`
                  flex items-center gap-1 px-2 py-1.5 rounded text-[10px] font-medium
                  transition-colors
                  ${config.mode === mode.value
                    ? 'bg-accent-primary/20 text-accent-primary'
                    : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary'
                  }
                `}
              >
                {mode.icon}
                {mode.label}
              </Button>
            ))}
          </div>
        </div>
      </div>

      {/* Advanced Options (collapsible) */}
      {showAdvanced && (
        <div className="mt-4 pt-4 border-t border-dark-border space-y-4">
          {/* Swing Control */}
          <div>
            <div className="text-[10px] text-text-muted uppercase mb-2">Swing</div>
            <div className="flex items-center gap-3">
              <Knob value={config.swing ?? 0} min={0} max={100} step={1} onChange={(v) => updateConfig({ swing: Math.round(v) })} size="sm" hideValue />
              <span className="text-xs text-text-secondary w-12 text-right font-mono">
                {config.swing ?? 0}%
              </span>
            </div>
          </div>

          {/* Mini Keyboard */}
          <div>
            <div className="text-[10px] text-text-muted uppercase mb-2">Pattern Notes</div>
            <MiniKeyboard
              steps={config.steps}
              currentStep={currentStep}
              isPlaying={isPlaying && config.enabled}
              baseNote="C4"
              octaves={3}
            />
          </div>
        </div>
      )}

      {/* Info Footer */}
      <div className="mt-3 text-[10px] text-text-muted text-center">
        {config.enabled ? (
          <>
            {config.steps.length} steps
            {config.speedUnit === 'hz' && ` at ${config.speed}Hz = ${(1000 / config.speed * config.steps.length).toFixed(0)}ms cycle`}
            {config.speedUnit === 'ticks' && ` every ${config.speed} ticks`}
            {config.speedUnit === 'division' && ` every 1/${config.speed} note`}
            {config.swing && config.swing > 0 ? ` with ${config.swing}% swing` : ''}
          </>
        ) : (
          'Enable to hear rapid note cycling like classic 8-bit games'
        )}
      </div>

      {/* Preset Browser Modal */}
      <ArpeggioPresetBrowser
        isOpen={showPresetBrowser}
        onClose={() => setShowPresetBrowser(false)}
        onSelect={handlePresetSelect}
        currentPresetId={undefined}
      />
    </section>
  );
};
