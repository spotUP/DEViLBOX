/**
 * RingsControls.tsx - Rings resonator edit view: every control of the module (two buttons, five knobs, five
 * attenuverters, five CV jacks, STRUM / V/OCT / EVEN patching) plus the internal modulation sources and plots.
 * Parameter order and ranges: src/engine/rings/RingsSynth.ts (RingsParam). Inventory:
 * thoughts/shared/research/rings-parameter-audit-2026-12-17.md.
 */

import React, { useRef, useEffect, useCallback } from 'react';
import {
  DEFAULT_RINGS, RINGS_FX_NAMES, RINGS_MODEL_NAMES, RINGS_POLYPHONY_NAMES, RINGS_SOURCE_NAMES,
  ringsAmountLabel, ringsFrequencyAmountLabel, ringsFrequencyLabel, ringsLfoRateLabel,
  type RingsConfig, type RingsParamKey,
} from '@/engine/rings/RingsSynth';
import { ParamSection } from '../shared/ParamSection';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { resolveColor } from '@components/ui/controlColor';
import { CurveCanvas } from '../curves/CurveCanvas';
import { ringsPlots } from '../curves/ringsCurves';

export interface RingsControlsProps {
  config: Partial<RingsConfig>;
  onChange: (updates: Partial<RingsConfig>) => void;
}

const options = (names: readonly string[]) => names.map((name, i) => ({ value: String(i), label: name }));
const pct = (v: number) => `${Math.round(v * 100)}%`;
const SELECT = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';
const HUES = ['cyan', 'violet', 'green', 'fuchsia', 'sky'] as const;
const noMarkerValue = () => 0;

/** One row per CV jack of the module, in panel order. */
const JACKS: { name: string; amount: RingsParamKey; source: RingsParamKey; fmt: (v: number) => string }[] = [
  { name: 'Brightness', amount: 'brightnessAmount', source: 'brightnessSource', fmt: ringsAmountLabel },
  { name: 'Frequency', amount: 'frequencyAmount', source: 'frequencySource', fmt: ringsFrequencyAmountLabel },
  { name: 'Damping', amount: 'dampingAmount', source: 'dampingSource', fmt: ringsAmountLabel },
  { name: 'Structure', amount: 'structureAmount', source: 'structureSource', fmt: ringsAmountLabel },
  { name: 'Position', amount: 'positionAmount', source: 'positionSource', fmt: ringsAmountLabel },
];

export const RingsControls: React.FC<RingsControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const updateParam = useCallback((key: RingsParamKey, value: number) => {
    onChange({ ...configRef.current, [key]: value });
  }, [onChange]);

  const merged = { ...DEFAULT_RINGS, ...config };
  const plots = ringsPlots(merged, HUES.map((hue) => resolveColor(`var(--hue-${hue})`)));
  const knob = (key: RingsParamKey, label: string, fmt: (v: number) => string = pct, bipolar = false) => (
    <Knob key={key} value={merged[key]} min={0} max={1} onChange={(v) => updateParam(key, v)} label={label}
      defaultValue={DEFAULT_RINGS[key]} paramKey={`rings.${key}`} formatValue={fmt} bipolar={bipolar} />
  );
  const toggle = (key: RingsParamKey, label: string) => (
    <Toggle label={label} value={merged[key] >= 0.5} onChange={(on) => updateParam(key, on ? 1 : 0)} />
  );

  return (
    <div className="p-4 text-xs">
      <>
        <ParamSection title="Resonator Model" className="break-inside-avoid mb-3">
          <CustomSelect value={String(Math.round(merged.model))} onChange={(v) => updateParam('model', Number(v))}
            options={options(RINGS_MODEL_NAMES)} className={SELECT} />
        </ParamSection>
        <ParamSection title="Polyphony" className="break-inside-avoid mb-3">
          <CustomSelect value={String(Math.round(merged.polyphony))} onChange={(v) => updateParam('polyphony', Number(v))}
            options={options(RINGS_POLYPHONY_NAMES)} className={SELECT} />
        </ParamSection>
        {Math.round(merged.model) === RINGS_MODEL_NAMES.length - 1 && (
          <ParamSection title="Disastrous Peace Effect" className="break-inside-avoid mb-3">
            <CustomSelect value={String(Math.round(merged.fx))} onChange={(v) => updateParam('fx', Number(v))}
              options={options(RINGS_FX_NAMES)} className={SELECT} />
          </ParamSection>
        )}
      </>
      <ParamSection title="Resonator" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">
          {knob('frequency', 'Frequency', ringsFrequencyLabel)}{knob('structure', 'Structure')}
          {knob('brightness', 'Brightness')}{knob('damping', 'Damping')}{knob('position', 'Position')}
        </div>
      </ParamSection>
      <ParamSection title="Modulation Jacks and Attenuverters" className="break-inside-avoid mb-3">
        <div className="grid grid-cols-2 gap-2">
          {plots.map((plot) => (
            <CurveCanvas key={plot.curve.label} curve={plot.curve} series={plot.series} readout={plot.readout}
              accent={plot.series[0]?.color ?? ''} get={noMarkerValue} />
          ))}
        </div>
        <div className="flex flex-wrap gap-3">
          {JACKS.map((jack) => (
            <div key={jack.name} className="flex flex-col items-center gap-1">
              {knob(jack.amount, `${jack.name} Attenuverter`, jack.fmt, true)}
              <CustomSelect value={String(Math.round(merged[jack.source]))} onChange={(v) => updateParam(jack.source, Number(v))}
                options={options(RINGS_SOURCE_NAMES)} className={SELECT} title={`${jack.name} Jack Source`} />
            </div>
          ))}
          {knob('lfoRate', 'Oscillator Rate', ringsLfoRateLabel)}
          {knob('modulationDepth', 'Modulation Depth')}
        </div>
      </ParamSection>
      <ParamSection title="Patching" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap items-center gap-4">
          {toggle('strumPatched', 'Strum Jack: each note strums')}
          {toggle('notePatched', 'Volt per Octave Jack: notes set the pitch')}
          {toggle('evenPatched', 'Even Jack: odd and even partials on separate sides')}
        </div>
      </ParamSection>
      <ParamSection title="Output" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">{knob('volume', 'Volume')}</div>
      </ParamSection>
      <p className="text-[9px] font-mono text-text-muted">Mutable Instruments Rings by Emilie Gillet (MIT)</p>
    </div>
  );
};

export default RingsControls;
