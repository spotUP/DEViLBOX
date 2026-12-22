/**
 * TulleControls.tsx - Tulle grain synth (LOOM-8 port by Charles Vestal): preset and sample pickers plus one knob per parameter.
 * Parameter order and ranges: src/engine/tulle/TulleSynth.ts.
 */

import React, { useRef, useEffect, useCallback } from 'react';
import { ParamSection } from '../shared/ParamSection';
import type { TulleConfig } from '@/engine/tulle/TulleSynth';
import { DEFAULT_TULLE, TULLE_SAMPLE_NAMES } from '@/engine/tulle/TulleSynth';
import { TULLE_PRESETS, tulleFromUpstream, tullePresetIndex } from '@/engine/tulle/tullePresets';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { presetIndexOptions } from '@lib/presets/presetGroups';

export interface TulleControlsProps {
  config: Partial<TulleConfig>;
  onChange: (updates: Partial<TulleConfig>) => void;
}

const PRESET_OPTIONS = [{ value: '-1', label: 'Edited' }, ...presetIndexOptions(TULLE_PRESETS)];
const SAMPLE_OPTIONS = TULLE_SAMPLE_NAMES.map((n, i) => ({ value: String(i), label: n }));
const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';

const fmtPct = (v: number) => `${Math.round(v * 100)}%`;

type KnobKey = Exclude<keyof TulleConfig, 'sample'>;
const SOURCE: { key: KnobKey; label: string }[] = [
  { key: 'position', label: 'Position' },
  { key: 'spray', label: 'Spray' },
  { key: 'scan', label: 'Scan' },
];
const GRAINS: { key: KnobKey; label: string }[] = [
  { key: 'size', label: 'Size' },
  { key: 'density', label: 'Density' },
  { key: 'pitch', label: 'Pitch Spread' },
  { key: 'width', label: 'Width' },
  { key: 'shape', label: 'Shape' },
  { key: 'reverse', label: 'Reverse' },
];
const ENVELOPE: { key: KnobKey; label: string }[] = [
  { key: 'attack', label: 'Attack' },
  { key: 'decay', label: 'Decay' },
  { key: 'sustain', label: 'Sustain' },
  { key: 'release', label: 'Release' },
  { key: 'volume', label: 'Volume' },
];
const FILTER: { key: KnobKey; label: string }[] = [
  { key: 'cutoff', label: 'Cutoff' },
  { key: 'resonance', label: 'Resonance' },
];
const SENDS: { key: KnobKey; label: string }[] = [
  { key: 'delaySend', label: 'Delay Send' },
  { key: 'reverbSend', label: 'Reverb Send' },
];

export const TulleControls: React.FC<TulleControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const updateParam = useCallback((key: keyof TulleConfig, value: number) => {
    onChange({ ...configRef.current, [key]: value });
  }, [onChange]);

  const merged = { ...DEFAULT_TULLE, ...config };

  const knob = (key: KnobKey, label: string) => (
    <Knob
      key={key}
      value={merged[key]}
      min={0}
      max={1}
      onChange={(v) => updateParam(key, v)}
      label={label}
      paramKey={`tulle.${key}`}
      formatValue={fmtPct}
    />
  );
  return (
    <div className="p-4 text-xs">
      <ParamSection title="Preset" className="break-inside-avoid mb-3">
        <CustomSelect
          value={String(tullePresetIndex(merged))}
          onChange={(v) => { const p = TULLE_PRESETS[Number(v)]; if (p) onChange(tulleFromUpstream(p)); }}
          options={PRESET_OPTIONS}
          className={SELECT_CLASS}
        />
      </ParamSection>
      <ParamSection title="Sample" className="break-inside-avoid mb-3">
        <CustomSelect value={String(Math.round(merged.sample))} onChange={(v) => updateParam('sample', Number(v))} options={SAMPLE_OPTIONS} className={SELECT_CLASS} />
        <div className="flex flex-wrap gap-3 mt-2">{SOURCE.map(({ key, label }) => knob(key, label))}</div>
      </ParamSection>
      <ParamSection title="Grains" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">{GRAINS.map(({ key, label }) => knob(key, label))}</div>
      </ParamSection>
      <ParamSection title="Envelope" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">{ENVELOPE.map(({ key, label }) => knob(key, label))}</div>
      </ParamSection>
      <ParamSection title="Filter" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">{FILTER.map(({ key, label }) => knob(key, label))}</div>
      </ParamSection>
      <ParamSection title="Sends" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">{SENDS.map(({ key, label }) => knob(key, label))}</div>
      </ParamSection>
    </div>
  );
};
