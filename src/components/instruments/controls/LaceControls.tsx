/**
 * LaceControls.tsx - Lace modal resonator: preset, material and exciter pickers plus one knob per parameter.
 * Parameter order and ranges: src/engine/lace/LaceSynth.ts.
 */

import React, { useRef, useEffect, useCallback } from 'react';
import type { LaceConfig } from '@/engine/lace/LaceSynth';
import {
  DEFAULT_LACE, LACE_MATERIAL_NAMES, LACE_EXCITER_NAMES, LACE_FILTER_TYPE_NAMES, LACE_MODE_NAMES, LACE_OCTAVE_NAMES,
} from '@/engine/lace/LaceSynth';
import { LACE_PRESETS, laceFromUpstream, lacePresetIndex } from '@/engine/lace/lacePresets';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { ParamSection } from '../shared/ParamSection';

export interface LaceControlsProps {
  config: Partial<LaceConfig>;
  onChange: (updates: Partial<LaceConfig>) => void;
}

const PRESET_OPTIONS = [{ value: '-1', label: 'Edited' }, ...LACE_PRESETS.map((p, i) => ({ value: String(i), label: p.name }))];
const MATERIAL_OPTIONS = LACE_MATERIAL_NAMES.map((n, i) => ({ value: String(i), label: n }));
const EXCITER_OPTIONS = LACE_EXCITER_NAMES.map((n, i) => ({ value: String(i), label: n }));
const FILTER_TYPE_OPTIONS = LACE_FILTER_TYPE_NAMES.map((n, i) => ({ value: String(i), label: n }));
const MODE_OPTIONS = LACE_MODE_NAMES.map((n, i) => ({ value: String(i), label: n }));
const OCTAVE_OPTIONS = LACE_OCTAVE_NAMES.map((n, i) => ({ value: String(i), label: n }));
const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';

const fmtPct = (v: number) => `${Math.round(v * 100)}%`;

type SelectKey = 'material' | 'exciter' | 'filterType' | 'mode' | 'octave';
type KnobKey = Exclude<keyof LaceConfig, SelectKey>;
const TONE: { key: KnobKey; label: string }[] = [
  { key: 'bright', label: 'Brightness' },
  { key: 'damp', label: 'Damping' },
  { key: 'position', label: 'Position' },
  { key: 'volume', label: 'Volume' },
];
const EXCITE: { key: KnobKey; label: string }[] = [
  { key: 'stretch', label: 'Stretch' },
  { key: 'spread', label: 'Spread' },
  { key: 'hardness', label: 'Hardness' },
];
const ENVELOPE: { key: KnobKey; label: string }[] = [
  { key: 'attack', label: 'Attack' },
  { key: 'decay', label: 'Decay' },
  { key: 'sustain', label: 'Sustain' },
  { key: 'release', label: 'Release' },
];
const FILTER: { key: KnobKey; label: string }[] = [
  { key: 'cutoff', label: 'Cutoff' },
  { key: 'resonance', label: 'Resonance' },
  { key: 'keytrack', label: 'Key Tracking' },
  { key: 'lowCut', label: 'Low Cut' },
];
const FILTER_ENV: { key: KnobKey; label: string }[] = [
  { key: 'filterEnv', label: 'Amount' },
  { key: 'filterAttack', label: 'Attack' },
  { key: 'filterDecay', label: 'Decay' },
  { key: 'filterSustain', label: 'Sustain' },
  { key: 'filterRelease', label: 'Release' },
];
const VOICE: { key: KnobKey; label: string }[] = [
  { key: 'glide', label: 'Glide' },
  { key: 'pan', label: 'Pan' },
];
const SENDS: { key: KnobKey; label: string }[] = [
  { key: 'delaySend', label: 'Delay Send' },
  { key: 'reverbSend', label: 'Reverb Send' },
];

export const LaceControls: React.FC<LaceControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const updateParam = useCallback((key: keyof LaceConfig, value: number) => {
    onChange({ ...configRef.current, [key]: value });
  }, [onChange]);

  const merged = { ...DEFAULT_LACE, ...config };

  const knob = (key: KnobKey, label: string) => (
    <Knob
      key={key}
      value={merged[key]}
      min={0}
      max={1}
      onChange={(v) => updateParam(key, v)}
      label={label}
      paramKey={`lace.${key}`}
      formatValue={fmtPct}
    />
  );
  return (
    <div className="p-4 text-xs">
      <ParamSection title="Preset" className="break-inside-avoid mb-3">
        <CustomSelect
          value={String(lacePresetIndex(merged))}
          onChange={(v) => { const p = LACE_PRESETS[Number(v)]; if (p) onChange(laceFromUpstream(p)); }}
          options={PRESET_OPTIONS}
          className={SELECT_CLASS}
        />
      </ParamSection>
      <ParamSection title="Material" className="break-inside-avoid mb-3">
        <CustomSelect value={String(Math.round(merged.material))} onChange={(v) => updateParam('material', Number(v))} options={MATERIAL_OPTIONS} className={SELECT_CLASS} />
      </ParamSection>
      <ParamSection title="Tone" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">{TONE.map(({ key, label }) => knob(key, label))}</div>
      </ParamSection>
      <ParamSection title="Exciter" className="break-inside-avoid mb-3">
        <CustomSelect value={String(Math.round(merged.exciter))} onChange={(v) => updateParam('exciter', Number(v))} options={EXCITER_OPTIONS} className={SELECT_CLASS} />
        <div className="flex flex-wrap gap-3">{EXCITE.map(({ key, label }) => knob(key, label))}</div>
      </ParamSection>
      <ParamSection title="Envelope" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">{ENVELOPE.map(({ key, label }) => knob(key, label))}</div>
      </ParamSection>
      <ParamSection title="Filter" className="break-inside-avoid mb-3">
        <CustomSelect value={String(Math.round(merged.filterType))} onChange={(v) => updateParam('filterType', Number(v))} options={FILTER_TYPE_OPTIONS} className={SELECT_CLASS} />
        <div className="flex flex-wrap gap-3">{FILTER.map(({ key, label }) => knob(key, label))}</div>
      </ParamSection>
      <ParamSection title="Filter Envelope" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">{FILTER_ENV.map(({ key, label }) => knob(key, label))}</div>
      </ParamSection>
      <ParamSection title="Voice" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">
          <CustomSelect value={String(Math.round(merged.mode))} onChange={(v) => updateParam('mode', Number(v))} options={MODE_OPTIONS} className={SELECT_CLASS} />
          <CustomSelect value={String(Math.round(merged.octave))} onChange={(v) => updateParam('octave', Number(v))} options={OCTAVE_OPTIONS} className={SELECT_CLASS} />
        </div>
        <div className="flex flex-wrap gap-3">{VOICE.map(({ key, label }) => knob(key, label))}</div>
      </ParamSection>
      <ParamSection title="Sends" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">{SENDS.map(({ key, label }) => knob(key, label))}</div>
      </ParamSection>
    </div>
  );
};
