/**
 * LaceControls.tsx - Lace modal resonator: preset, material and exciter pickers plus one knob per parameter.
 * Parameter order and ranges: src/engine/lace/LaceSynth.ts.
 */

import React, { useRef, useEffect, useCallback } from 'react';
import type { LaceConfig } from '@/engine/lace/LaceSynth';
import {
  DEFAULT_LACE, LACE_MATERIAL_NAMES, LACE_EXCITER_NAMES, LACE_FILTER_TYPE_NAMES, LACE_MODE_NAMES, LACE_OCTAVE_NAMES,
  LACE_LFO_TYPE_NAMES, LACE_LFO_TARGET_NAMES, LACE_LFO_CONTROL_NAMES, LACE_LFO_SHAPE_NAMES, LACE_WOBBLE_SHAPE_NAMES,
  LACE_MENV_TARGET_NAMES, LACE_CHAR_TYPE_NAMES, LACE_BEND_NAMES,
} from '@/engine/lace/LaceSynth';
import { Toggle } from '@components/controls/Toggle';
import { LACE_PRESETS, laceFromUpstream, lacePresetIndex } from '@/engine/lace/lacePresets';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { ParamSection } from '../shared/ParamSection';
import { presetIndexOptions } from '@lib/presets/presetGroups';

export interface LaceControlsProps {
  config: Partial<LaceConfig>;
  onChange: (updates: Partial<LaceConfig>) => void;
}

const PRESET_OPTIONS = [{ value: '-1', label: 'Edited' }, ...presetIndexOptions(LACE_PRESETS)];
const MATERIAL_OPTIONS = LACE_MATERIAL_NAMES.map((n, i) => ({ value: String(i), label: n }));
const EXCITER_OPTIONS = LACE_EXCITER_NAMES.map((n, i) => ({ value: String(i), label: n }));
const FILTER_TYPE_OPTIONS = LACE_FILTER_TYPE_NAMES.map((n, i) => ({ value: String(i), label: n }));
const MODE_OPTIONS = LACE_MODE_NAMES.map((n, i) => ({ value: String(i), label: n }));
const OCTAVE_OPTIONS = LACE_OCTAVE_NAMES.map((n, i) => ({ value: String(i), label: n }));
const toOptions = (names: readonly string[]) => names.map((n, i) => ({ value: String(i), label: n }));
const LFO_TYPE_OPTIONS = toOptions(LACE_LFO_TYPE_NAMES);
const LFO_TARGET_OPTIONS = toOptions(LACE_LFO_TARGET_NAMES);
const LFO_CONTROL_OPTIONS = LACE_LFO_CONTROL_NAMES.map(toOptions);
const LFO_SHAPE_OPTIONS = toOptions(LACE_LFO_SHAPE_NAMES);
const WOBBLE_SHAPE_OPTIONS = toOptions(LACE_WOBBLE_SHAPE_NAMES);
const MENV_TARGET_OPTIONS = toOptions(LACE_MENV_TARGET_NAMES);
const CHAR_TYPE_OPTIONS = toOptions(LACE_CHAR_TYPE_NAMES);
const BEND_OPTIONS = LACE_BEND_NAMES.map((n, i) => ({ value: String(i), label: `${n} Semitones` }));
const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';

const fmtPct = (v: number) => `${Math.round(v * 100)}%`;

type SelectKey = 'material' | 'exciter' | 'filterType' | 'mode' | 'octave' | 'lfoType' | 'lfoTarget' | 'lfoControl'
  | 'lfoShape' | 'menv1Target' | 'menv1Loop' | 'menv2Target' | 'menv2Loop' | 'charType' | 'bendRange';
type KnobKey = Exclude<keyof LaceConfig, SelectKey>;
const LFO: { key: KnobKey; label: string }[] = [
  { key: 'lfoRate', label: 'Rate' }, { key: 'lfoAmount', label: 'Amount' }, { key: 'lfoFade', label: 'Fade' }, { key: 'lfoVolume', label: 'Tremolo' },
];
const menvKnobs = (n: 1 | 2): { key: KnobKey; label: string }[] => [
  { key: `menv${n}Attack`, label: 'Attack' }, { key: `menv${n}Decay`, label: 'Decay' }, { key: `menv${n}Sustain`, label: 'Sustain' },
  { key: `menv${n}Release`, label: 'Release' }, { key: `menv${n}Amount`, label: 'Amount' },
];
const MENV1 = menvKnobs(1);
const MENV2 = menvKnobs(2);
const CHARACTER: { key: KnobKey; label: string }[] = [
  { key: 'charAmount', label: 'Amount' }, { key: 'charTone', label: 'Tone' }, { key: 'charMix', label: 'Mix' },
];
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
  const select = (key: SelectKey, options: { value: string; label: string }[]) => (
    <CustomSelect key={key} value={String(Math.round(merged[key]))} onChange={(v) => updateParam(key, Number(v))} options={options} className={SELECT_CLASS} />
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
          {select('bendRange', BEND_OPTIONS)}
        </div>
        <div className="flex flex-wrap gap-3">{VOICE.map(({ key, label }) => knob(key, label))}</div>
      </ParamSection>
      <ParamSection title="LFO" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">
          {select('lfoType', LFO_TYPE_OPTIONS)}
          {select('lfoTarget', LFO_TARGET_OPTIONS)}
          {select('lfoControl', LFO_CONTROL_OPTIONS[Math.round(merged.lfoTarget) & 3] ?? LFO_CONTROL_OPTIONS[0])}
          {select('lfoShape', Math.round(merged.lfoType) === 2 ? WOBBLE_SHAPE_OPTIONS : LFO_SHAPE_OPTIONS)}
        </div>
        <div className="flex flex-wrap gap-3">{LFO.map(({ key, label }) => knob(key, label))}</div>
      </ParamSection>
      {([1, 2] as const).map((n) => (
        <ParamSection key={n} title={`Modulation Envelope ${n}`} className="break-inside-avoid mb-3">
          <div className="flex flex-wrap gap-3 items-center">
            {select(`menv${n}Target`, MENV_TARGET_OPTIONS)}
            <Toggle label="Loop" value={merged[`menv${n}Loop`] >= 0.5} onChange={(on) => updateParam(`menv${n}Loop`, on ? 1 : 0)} />
          </div>
          <div className="flex flex-wrap gap-3">{(n === 1 ? MENV1 : MENV2).map(({ key, label }) => knob(key, label))}</div>
        </ParamSection>
      ))}
      <ParamSection title="Character" className="break-inside-avoid mb-3">
        {select('charType', CHAR_TYPE_OPTIONS)}
        <div className="flex flex-wrap gap-3">{CHARACTER.map(({ key, label }) => knob(key, label))}</div>
      </ParamSection>
      <ParamSection title="Sends" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">{SENDS.map(({ key, label }) => knob(key, label))}</div>
      </ParamSection>
    </div>
  );
};
