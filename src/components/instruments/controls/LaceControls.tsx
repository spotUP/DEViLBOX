/**
 * LaceControls.tsx - Lace modal resonator: preset, material and exciter pickers plus one knob per parameter.
 * Parameter order and ranges: src/engine/lace/LaceSynth.ts.
 */

import React, { useRef, useEffect, useCallback } from 'react';
import type { LaceConfig } from '@/engine/lace/LaceSynth';
import { DEFAULT_LACE, LACE_MATERIAL_NAMES, LACE_EXCITER_NAMES } from '@/engine/lace/LaceSynth';
import { LACE_PRESETS, laceFromUpstream, lacePresetIndex } from '@/engine/lace/lacePresets';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';

export interface LaceControlsProps {
  config: Partial<LaceConfig>;
  onChange: (updates: Partial<LaceConfig>) => void;
}

const PRESET_OPTIONS = [{ value: '-1', label: 'Edited' }, ...LACE_PRESETS.map((p, i) => ({ value: String(i), label: p.name }))];
const MATERIAL_OPTIONS = LACE_MATERIAL_NAMES.map((n, i) => ({ value: String(i), label: n }));
const EXCITER_OPTIONS = LACE_EXCITER_NAMES.map((n, i) => ({ value: String(i), label: n }));
const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';

const fmtPct = (v: number) => `${Math.round(v * 100)}%`;

type KnobKey = Exclude<keyof LaceConfig, 'material' | 'exciter'>;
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
  const heading = (text: string) => (
    <h3 className="text-[10px] font-mono text-text-muted mb-2 border-b border-dark-border pb-1">{text}</h3>
  );

  return (
    <div className="p-4 space-y-4 text-xs">
      <div>
        {heading('Preset')}
        <CustomSelect
          value={String(lacePresetIndex(merged))}
          onChange={(v) => { const p = LACE_PRESETS[Number(v)]; if (p) onChange(laceFromUpstream(p)); }}
          options={PRESET_OPTIONS}
          className={SELECT_CLASS}
        />
      </div>
      <div>
        {heading('Material')}
        <CustomSelect value={String(Math.round(merged.material))} onChange={(v) => updateParam('material', Number(v))} options={MATERIAL_OPTIONS} className={SELECT_CLASS} />
      </div>
      <div>
        {heading('Tone')}
        <div className="flex flex-wrap gap-3">{TONE.map(({ key, label }) => knob(key, label))}</div>
      </div>
      <div>
        {heading('Exciter')}
        <CustomSelect value={String(Math.round(merged.exciter))} onChange={(v) => updateParam('exciter', Number(v))} options={EXCITER_OPTIONS} className={SELECT_CLASS} />
        <div className="flex flex-wrap gap-3 mt-2">{EXCITE.map(({ key, label }) => knob(key, label))}</div>
      </div>
      <div>
        {heading('Envelope')}
        <div className="flex flex-wrap gap-3">{ENVELOPE.map(({ key, label }) => knob(key, label))}</div>
      </div>
      <div>
        {heading('Filter')}
        <div className="flex flex-wrap gap-3">{FILTER.map(({ key, label }) => knob(key, label))}</div>
      </div>
      <div>
        {heading('Sends')}
        <div className="flex flex-wrap gap-3">{SENDS.map(({ key, label }) => knob(key, label))}</div>
      </div>
    </div>
  );
};
