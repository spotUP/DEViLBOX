/**
 * DavidWhittakerControls.tsx — David Whittaker instrument editor
 *
 * Exposes all DavidWhittakerConfig parameters: volume, relative tuning,
 * vibrato, and editable volume/frequency sequences.
 *
 * Enhanced with SequenceEditor (replaces SVG mini-charts + raw grids).
 */

import { Button } from '@components/ui/Button';
import React, { useRef, useEffect, useCallback, useState } from 'react';
import type { DavidWhittakerConfig, UADEChipRamInfo } from '@/types/instrument';
import { Knob } from '@components/controls/Knob';
import { SectionLabel, SequenceEditor } from '@components/instruments/shared';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
import type { SequencePreset } from '@components/instruments/shared';
import { DavidWhittakerEngine } from '@/engine/davidwhittaker/DavidWhittakerEngine';
import { dwSequenceSteps, dwTuning } from '@/engine/davidwhittaker/dwKeyNote';
import { DEFAULT_DAVID_WHITTAKER } from '@/types/instrument/defaults';

interface DavidWhittakerControlsProps {
  config: DavidWhittakerConfig;
  onChange: (updates: Partial<DavidWhittakerConfig>) => void;
  volseqPlaybackPosition?: number;
  frqseqPlaybackPosition?: number;
  /** Present when this instrument was loaded via UADE's native DavidWhittaker parser. */
  uadeChipRam?: UADEChipRamInfo;
}

type DWTab = 'main' | 'sequences';

// ── Presets ────────────────────────────────────────────────────────────────────

const VOLSEQ_PRESETS: SequencePreset[] = [
  { name: 'Attack',  data: [0, 10, 20, 35, 50, 60, 64, 58, 50, 42], loop: 9 },
  { name: 'Organ',   data: [64, 60, 58, 55, 52, 50, 48, 46], loop: 7 },
  { name: 'Pluck',   data: [64, 50, 38, 28, 20, 14, 9, 5, 2, 0] },
  { name: 'Pad',     data: [0, 12, 26, 42, 56, 64], loop: 5 },
  { name: 'Full',    data: [64], loop: 0 },
];

const FRQSEQ_PRESETS: SequencePreset[] = [
  { name: 'Vibrato',    data: [0, 3, 5, 3, 0, -3, -5, -3], loop: 0 },
  { name: 'Slide Up',   data: [-12, -9, -6, -3, 0], loop: 4 },
  { name: 'Slide Down', data: [12, 9, 6, 3, 0], loop: 4 },
  { name: 'Tremolo',    data: [0, 6, 12, 6], loop: 0 },
  { name: 'Flat',       data: [0] },
];

// ── Component ──────────────────────────────────────────────────────────────────

export const DavidWhittakerControls: React.FC<DavidWhittakerControlsProps> = ({
  config,
  onChange,
  volseqPlaybackPosition,
  frqseqPlaybackPosition,
}) => {
  const [activeTab, setActiveTab] = useState<DWTab>('main');

  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const { accent, knob, dim, panelBg, panelStyle } = useInstrumentColors('#44aaff', { knob: '#66bbff', dim: '#001833' });

  const upd = useCallback(<K extends keyof DavidWhittakerConfig>(key: K, value: DavidWhittakerConfig[K]) => {
    onChange({ [key]: value } as Partial<DavidWhittakerConfig>);
    // Push numeric params to WASM engine if running
    if (typeof value === 'number' && DavidWhittakerEngine.hasInstance()) {
      const paramMap: Record<string, string> = { defaultVolume: 'volume', relative: 'fineTunePeriod' };
      const wasmKey = paramMap[key as string];
      if (wasmKey) DavidWhittakerEngine.getInstance().setInstrumentParam(configRef.current.sampleIndex ?? 0, wasmKey, value);
    }
  }, [onChange]);

  // ── MAIN TAB ──────────────────────────────────────────────────────────────
  const renderMain = () => {
    const relVal = dwTuning(config.relative) || (DEFAULT_DAVID_WHITTAKER.relative ?? 0);
    const approxHz = Math.round(3579545 / relVal);

    return (
      <div className="flex flex-col gap-3 p-3 overflow-y-auto" style={{ maxHeight: 'calc(var(--app-vh) - 280px)' }}>
        {/* Volume & Tuning */}
        <div className={`rounded-lg border p-3 ${panelBg} break-inside-avoid`} style={panelStyle}>
          <SectionLabel color={accent} label="Volume & Tuning" />
          <div className="flex items-start gap-3">
            <Knob
              modulationLane="davidWhittaker.defaultVolume"
              value={config.defaultVolume ?? 64}
              min={0} max={64} step={1}
              onChange={(v) => upd('defaultVolume', Math.round(v))}
              label="Volume" color={knob}
              formatValue={(v) => Math.round(v).toString()}
            />
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-bold uppercase tracking-wider"
                style={{ color: accent, opacity: 0.7 }}>
                Relative
              </label>
              <input
                type="number"
                value={relVal}
                min={64} max={65535}
                onChange={(e) => {
                  const val = parseInt(e.target.value);
                  if (!isNaN(val)) upd('relative', Math.max(64, Math.min(65535, val)));
                }}
                className="text-[11px] font-mono border rounded px-2 py-1"
                style={{ width: '80px', background: 'var(--color-bg-tertiary)', borderColor: dim, color: accent }}
              />
              <span className="text-[10px] text-text-muted">
                3579545 / value ≈ {approxHz} Hz
              </span>
            </div>
          </div>
        </div>

        {/* Vibrato */}
        <div className={`rounded-lg border p-3 ${panelBg} break-inside-avoid`} style={panelStyle}>
          <SectionLabel color={accent} label="Vibrato" />
          <div className="flex gap-4">
            <Knob
              modulationLane="davidWhittaker.vibratoSpeed"
              value={config.vibratoSpeed ?? 0}
              min={0} max={255} step={1}
              onChange={(v) => upd('vibratoSpeed', Math.round(v))}
              label="Speed" color={knob}
              formatValue={(v) => Math.round(v).toString()}
            />
            <Knob
              modulationLane="davidWhittaker.vibratoDepth"
              value={config.vibratoDepth ?? 0}
              min={0} max={255} step={1}
              onChange={(v) => upd('vibratoDepth', Math.round(v))}
              label="Depth" color={knob}
              formatValue={(v) => Math.round(v).toString()}
            />
          </div>
        </div>
      </div>
    );
  };

  // ── SEQUENCES TAB ─────────────────────────────────────────────────────────
  const renderSequences = () => {
    const volseq = dwSequenceSteps(config.volseq);
    const frqseq = dwSequenceSteps(config.frqseq);

    return (
      <div className="flex flex-col gap-3 p-3 overflow-y-auto" style={{ maxHeight: 'calc(var(--app-vh) - 280px)' }}>

        {/* Volume Sequence — 0-64 volume levels */}
        <div className={`rounded-lg border p-3 ${panelBg} break-inside-avoid`} style={panelStyle}>
          <SectionLabel color={accent} label="Volume Sequence" />
          <SequenceEditor
            label="volseq"
            data={volseq}
            onChange={(d) => upd('volseq', d)}
            min={0} max={64}
            presets={VOLSEQ_PRESETS}
            playbackPosition={volseqPlaybackPosition}
            color={accent}
            height={80}
          />
          <p className="text-[9px] text-text-muted mt-1">
            Volume level per step (0–64). The last step is held.
          </p>
        </div>

        {/* Frequency Sequence — semitone offsets */}
        <div className={`rounded-lg border p-3 ${panelBg} break-inside-avoid`} style={panelStyle}>
          <SectionLabel color={accent} label="Frequency Sequence" />
          <SequenceEditor
            label="frqseq"
            data={frqseq}
            onChange={(d) => upd('frqseq', d)}
            min={-127} max={127}
            bipolar
            showNoteNames
            presets={FRQSEQ_PRESETS}
            playbackPosition={frqseqPlaybackPosition}
            color={knob}
            height={80}
          />
          <p className="text-[9px] text-text-muted mt-1">
            Semitone offsets from note pitch per step. The sequence starts over after the last step.
          </p>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex border-b" style={{ borderColor: dim }}>
        {([['main', 'Parameters'], ['sequences', 'Sequences']] as const).map(([id, label]) => (
          <Button variant="default" size="sm" role="tab" aria-selected={activeTab === id}
            key={id}
            onClick={() => setActiveTab(id)}
            className={`px-4 py-2 text-xs uppercase tracking-wider transition-colors border-b-2 ${activeTab === id ? 'border-accent-primary text-accent-primary bg-dark-bgSecondary' : 'border-transparent text-text-muted'}`}
          >
            {label}
          </Button>
        ))}
      </div>
      {activeTab === 'main'      && renderMain()}
      {activeTab === 'sequences' && renderSequences()}
    </div>
  );
};
