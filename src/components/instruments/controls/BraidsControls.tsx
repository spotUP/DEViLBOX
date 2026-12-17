/**
 * BraidsControls.tsx - Braids macro oscillator: model picker plus one knob per parameter.
 * Parameter order and ranges: src/engine/braids/BraidsSynth.ts (BraidsParam).
 */

import React, { useRef, useEffect, useCallback } from 'react';
import type { BraidsConfig } from '@/engine/braids/BraidsSynth';
import {
  DEFAULT_BRAIDS, BRAIDS_MODEL_NAMES, BRAIDS_NUM_CANE, BRAIDS_NUM_LOOM, BRAIDS_SETTINGS, braidsSettingLabel,
  BRAIDS_SOURCE_NAMES, braidsCoarseLabel, braidsFineLabel,
} from '@/engine/braids/BraidsSynth';
import { ParamSection } from '../shared/ParamSection';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { Toggle } from '@components/controls/Toggle';

export interface BraidsControlsProps {
  config: Partial<BraidsConfig>;
  onChange: (updates: Partial<BraidsConfig>) => void;
}

const modelOption = (name: string, i: number) => ({ value: String(i), label: name });
const MODEL_OPTIONS = [
  { label: 'Physical Models', options: BRAIDS_MODEL_NAMES.slice(0, BRAIDS_NUM_CANE).map((n, i) => modelOption(n, i)) },
  { label: 'Voices', options: BRAIDS_MODEL_NAMES.slice(BRAIDS_NUM_CANE, BRAIDS_NUM_LOOM).map((n, i) => modelOption(n, i + BRAIDS_NUM_CANE)) },
  { label: 'Oscillators', options: BRAIDS_MODEL_NAMES.slice(BRAIDS_NUM_LOOM).map((n, i) => modelOption(n, i + BRAIDS_NUM_LOOM)) },
];

const SOURCE_OPTIONS = BRAIDS_SOURCE_NAMES.map((label, i) => ({ value: String(i), label }));
const JACKS = [['fmSource', 'FM Jack'], ['timbreSource', 'Timbre Jack'], ['colorSource', 'Color Jack']] as const;
const SELECT = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';
// Attenuverter: 0.5 is zero, the ends are full inverted / full positive.
const fmtAmount = (v: number) => `${Math.round((v - 0.5) * 200)}%`;

const fmtPct = (v: number) => `${Math.round(v * 100)}%`;

const settingsIn = (keys: string[]) => BRAIDS_SETTINGS.filter((s) => keys.includes(s.key));
const SETTING_SECTIONS = [
  { title: 'Internal Envelope', settings: settingsIn(['adAttack', 'adDecay', 'adFm', 'adTimbre', 'adColor', 'adVca']) },
  { title: 'Pitch', settings: settingsIn(['pitchRange', 'octave', 'scale', 'root', 'flatten', 'drift', 'trigDelay']) },
  { title: 'Output Character', settings: settingsIn(['bits', 'rate', 'signature']) },
];

type KnobKey = Exclude<keyof BraidsConfig, 'model'>;
const ENVELOPE: { key: KnobKey; label: string }[] = [
  { key: 'attack', label: 'Attack' },
  { key: 'decay', label: 'Decay' },
  { key: 'sustain', label: 'Sustain' },
  { key: 'release', label: 'Release' },
];

export const BraidsControls: React.FC<BraidsControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const updateParam = useCallback((key: keyof BraidsConfig, value: number) => {
    onChange({ ...configRef.current, [key]: value });
  }, [onChange]);

  const merged = { ...DEFAULT_BRAIDS, ...config };
  const model = Math.round(merged.model);
  // The third parameter exists only on the physical models (damping) and the voices (breath).
  const thirdLabel = model < BRAIDS_NUM_CANE ? 'Damping' : model < BRAIDS_NUM_LOOM ? 'Breath' : null;

  const knob = (key: KnobKey, label: string, values?: string[]) => (
    <Knob
      key={key}
      value={merged[key]}
      min={0}
      max={1}
      step={values ? 1 / (values.length - 1) : undefined}
      onChange={(v) => updateParam(key, v)}
      label={label}
      paramKey={`braids.${key}`}
      formatValue={values ? (v) => braidsSettingLabel(values, v) : fmtPct}
    />
  );

  return (
    <div className="p-4 space-y-4 text-xs">
      <ParamSection title="Model" className="break-inside-avoid mb-3">
        <CustomSelect
          value={String(model)}
          onChange={(v) => updateParam('model', Number(v))}
          options={MODEL_OPTIONS}
          className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1"
        />
      </ParamSection>
      <ParamSection title="Tone" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">
          {knob('timbre', 'Timbre')}
          {knob('color', 'Color')}
          {thirdLabel && knob('damp', thirdLabel)}
          {knob('volume', 'Volume')}
        </div>
      </ParamSection>
      <ParamSection title="Panel Pitch" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">
          <Knob value={merged.coarse} min={0} max={1} onChange={(v) => updateParam('coarse', v)} label="Coarse" paramKey="braids.coarse" formatValue={braidsCoarseLabel} />
          <Knob value={merged.fine} min={0} max={1} onChange={(v) => updateParam('fine', v)} label="Fine" paramKey="braids.fine" formatValue={braidsFineLabel} />
        </div>
      </ParamSection>
      <ParamSection title="Modulation" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3 mb-2">
          <Knob value={merged.fmAmount} min={0} max={1} onChange={(v) => updateParam('fmAmount', v)} label="FM Amount" paramKey="braids.fmAmount" formatValue={fmtAmount} />
          <Knob value={merged.timbreAmount} min={0} max={1} onChange={(v) => updateParam('timbreAmount', v)} label="Timbre Amount" paramKey="braids.timbreAmount" formatValue={fmtAmount} />
          {knob('lfoRate', 'LFO Rate')}
          {knob('modulationDepth', 'Modulation Depth')}
        </div>
        <div className="grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1 mb-2 max-w-md text-[10px] font-mono text-text-secondary">
          {JACKS.map(([key, label]) => (
            <React.Fragment key={key}>
              <span>{label}</span>
              <CustomSelect value={String(Math.round(merged[key]))} onChange={(v) => updateParam(key, Number(v))} options={SOURCE_OPTIONS} className={SELECT} />
            </React.Fragment>
          ))}
        </div>
        <Toggle label="Meta Mode (FM Jack Selects Model)" value={merged.meta >= 0.5} onChange={(on) => updateParam('meta', on ? 1 : 0)} />
      </ParamSection>
      <ParamSection title="Envelope" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">
          {ENVELOPE.map(({ key, label }) => knob(key, label))}
        </div>
      </ParamSection>
      {SETTING_SECTIONS.map(({ title, settings }) => (
        <ParamSection key={title} title={title} className="break-inside-avoid mb-3">
          <div className="flex flex-wrap gap-3">
            {settings.map(({ key, label, values }) => knob(key, label, values))}
          </div>
        </ParamSection>
      ))}
    </div>
  );
};
