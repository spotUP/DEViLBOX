/**
 * PlaitsControls.tsx - Plaits macro oscillator edit view: engine picker plus one control per parameter.
 * Parameter order and ranges: src/engine/plaits/PlaitsSynth.ts (PlaitsParam).
 */

import React, { useRef, useEffect, useCallback } from 'react';
import {
  DEFAULT_PLAITS, PLAITS_BANK_NAMES, PLAITS_ENGINE_CONTROLS, PLAITS_ENGINE_NAMES, PLAITS_OCTAVE_NAMES, PLAITS_SOURCE_NAMES,
  plaitsAmountLabel, plaitsFrequencyLabel, plaitsLfoRateLabel, type PlaitsConfig, type PlaitsParamKey, PLAITS_SPEECH_ENGINE,
} from '@/engine/plaits/PlaitsSynth';
import { ParamSection } from '../shared/ParamSection';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { PlaitsSpeechTextInput } from './PlaitsSpeechTextInput';
import { resolveColor } from '@components/ui/controlColor';
import { CurveCanvas } from '../curves/CurveCanvas';
import { plaitsPlots } from '../curves/plaitsCurves';

export interface PlaitsControlsProps {
  config: Partial<PlaitsConfig>;
  onChange: (updates: Partial<PlaitsConfig>) => void;
}

const ENGINE_OPTIONS = PLAITS_BANK_NAMES.map((bank, b) => ({
  label: bank,
  options: PLAITS_ENGINE_NAMES.slice(b * 8, b * 8 + 8).map((name, i) => ({ value: String(b * 8 + i), label: name })),
}));

const OCTAVE_OPTIONS = PLAITS_OCTAVE_NAMES.map((label, i) => ({ value: String(i), label }));
const SOURCE_OPTIONS = PLAITS_SOURCE_NAMES.map((label, i) => ({ value: String(i), label }));
const JACKS: readonly (readonly [PlaitsParamKey, string])[] = [
  ['modelSource', 'Model'], ['fmSource', 'Frequency Modulation'], ['harmonicsSource', 'Harmonics'],
  ['timbreSource', 'Timbre'], ['morphSource', 'Morph'],
];
const SELECT = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';

const HUES = ['cyan', 'violet'] as const;
const noMarkerValue = () => 0;
const pct = (v: number) => `${Math.round(v * 100)}%`;

export const PlaitsControls: React.FC<PlaitsControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const updateParam = useCallback((key: PlaitsParamKey, value: number) => {
    onChange({ ...configRef.current, [key]: value });
  }, [onChange]);

  const merged = { ...DEFAULT_PLAITS, ...config };
  const engine = Math.max(0, Math.min(PLAITS_ENGINE_NAMES.length - 1, Math.round(merged.engine)));
  const [harmonicsLabel, timbreLabel, morphLabel] = PLAITS_ENGINE_CONTROLS[engine];
  const gatePlots = plaitsPlots(merged, HUES.map((hue) => resolveColor(`var(--hue-${hue})`)));

  const knob = (key: PlaitsParamKey, label: string, fmt: (v: number) => string = pct, title?: string, bipolar = false) => (
    <Knob
      key={key}
      value={merged[key]}
      min={0}
      max={1}
      onChange={(v) => updateParam(key, v)}
      label={label}
      bipolar={bipolar}
      defaultValue={DEFAULT_PLAITS[key]}
      paramKey={`plaits.${key}`}
      formatValue={fmt}
      title={title}
    />
  );

  return (
    <div className="p-4 text-xs">
      <ParamSection title="Engine" className="break-inside-avoid mb-3">
        <CustomSelect
          value={String(engine)}
          onChange={(v) => updateParam('engine', Number(v))}
          options={ENGINE_OPTIONS}
          className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1"
        />
      </ParamSection>
      <ParamSection title="Oscillator" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">
          {knob('frequency', 'Frequency', (v) => plaitsFrequencyLabel(v, merged.octave))}
          {knob('harmonics', 'Harmonics', pct, harmonicsLabel)}
          {knob('timbre', 'Timbre', pct, timbreLabel)}
          {knob('morph', 'Morph', pct, morphLabel)}
        </div>
        <p className="text-[9px] font-mono text-text-muted">
          Harmonics: {harmonicsLabel} / Timbre: {timbreLabel} / Morph: {morphLabel}
        </p>
        {engine === PLAITS_SPEECH_ENGINE && (
          <PlaitsSpeechTextInput
            value={merged.speechText ?? ''}
            onCommit={(speechText) => onChange({ ...configRef.current, speechText })}
          />
        )}
        <label className="flex items-center gap-2 text-[10px] font-mono text-text-secondary">
          Frequency Range
          <CustomSelect value={String(Math.round(merged.octave))} onChange={(v) => updateParam('octave', Number(v))} options={OCTAVE_OPTIONS} className={SELECT} />
        </label>
      </ParamSection>
      <ParamSection title="Modulation Amounts" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">
          {knob('fmAmount', 'FM Amount', plaitsAmountLabel, 'Frequency modulation attenuverter', true)}
          {knob('timbreAmount', 'Timbre Amount', plaitsAmountLabel, 'Timbre attenuverter', true)}
          {knob('morphAmount', 'Morph Amount', plaitsAmountLabel, 'Morph attenuverter', true)}
        </div>
        <p className="text-[9px] font-mono text-text-muted">
          A jack left unpatched puts its attenuverter on the internal decay envelope, as on the module.
        </p>
      </ParamSection>
      <ParamSection title="Control Voltage Jacks" className="break-inside-avoid mb-3">
        <div className="grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1 text-[10px] font-mono text-text-secondary">
          {JACKS.map(([key, label]) => (
            <React.Fragment key={key}>
              <span>{label}</span>
              <CustomSelect value={String(Math.round(merged[key]))} onChange={(v) => updateParam(key, Number(v))} options={SOURCE_OPTIONS} className={SELECT} />
            </React.Fragment>
          ))}
        </div>
        <div className="flex flex-wrap gap-3">
          {knob('lfoRate', 'Oscillator Rate', plaitsLfoRateLabel, 'Internal low frequency oscillator rate')}
          {knob('modulationDepth', 'Depth', pct, 'Level of every patched source')}
        </div>
      </ParamSection>
      <ParamSection title="Low Pass Gate" className="break-inside-avoid mb-3">
        <div className="grid grid-cols-2 gap-2">
          {gatePlots.map((plot) => (
            <CurveCanvas
              key={plot.curve.label}
              curve={plot.curve}
              series={plot.series}
              readout={plot.readout}
              accent={plot.series[0]?.color ?? ''}
              get={noMarkerValue}
            />
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {knob('decay', 'Decay', pct, 'Internal envelope and low pass gate decay')}
          {knob('lpgColour', 'Gate Colour', pct, 'Low pass gate response: amplifier to filter')}
          <div className="flex flex-col gap-1">
            <Toggle label="Trigger" value={merged.triggerPatched >= 0.5} onChange={(on) => updateParam('triggerPatched', on ? 1 : 0)} />
            <Toggle label="Level" value={merged.levelPatched >= 0.5} onChange={(on) => updateParam('levelPatched', on ? 1 : 0)} />
          </div>
        </div>
      </ParamSection>
      <ParamSection title="Output" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">
          {knob('auxMix', 'Aux Mix', pct, 'Blend of the OUT and AUX outputs')}
          {knob('release', 'Release')}
          {knob('volume', 'Volume')}
        </div>
      </ParamSection>
      <p className="text-[9px] font-mono text-text-muted">Mutable Instruments Plaits by Emilie Gillet (MIT)</p>
    </div>
  );
};

export default PlaitsControls;
