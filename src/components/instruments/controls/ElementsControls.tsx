/**
 * ElementsControls.tsx - Elements modal voice edit view: one control per parameter of the module (27 pots,
 * 12 CV jacks, resonator model, Ominous Voice), with the plots of what the knobs do.
 * Parameter order and ranges: src/engine/elements/ElementsSynth.ts (ElementsParam).
 * Inventory: thoughts/shared/research/elements-parameter-audit-2026-12-17.md.
 */

import React, { useRef, useEffect, useCallback } from 'react';
import {
  DEFAULT_ELEMENTS, ELEMENTS_MODEL_NAMES, ELEMENTS_SOURCE_NAMES, elementsAmountLabel, elementsCoarseLabel,
  elementsFineLabel, elementsLfoRateLabel, type ElementsConfig, type ElementsParamKey,
} from '@/engine/elements/ElementsSynth';
import { ParamSection } from '../shared/ParamSection';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { resolveColor } from '@components/ui/controlColor';
import { CurveCanvas } from '../curves/CurveCanvas';
import { elementsPlots, type ElementsPlot } from '../curves/elementsCurves';

export interface ElementsControlsProps {
  config: Partial<ElementsConfig>;
  onChange: (updates: Partial<ElementsConfig>) => void;
}

const MODEL_OPTIONS = ELEMENTS_MODEL_NAMES.map((name, i) => ({ value: String(i), label: name }));
const SOURCE_OPTIONS = ELEMENTS_SOURCE_NAMES.map((label, i) => ({ value: String(i), label }));
/** The CV jacks, in panel order. */
const JACKS: readonly (readonly [ElementsParamKey, string])[] = [
  ['fmSource', 'Frequency Modulation'], ['strengthSource', 'Strength'],
  ['bowTimbreSource', 'Bow Timbre'], ['flowSource', 'Flow'], ['blowTimbreSource', 'Blow Timbre'],
  ['malletSource', 'Mallet'], ['strikeTimbreSource', 'Strike Timbre'],
  ['geometrySource', 'Geometry'], ['brightnessSource', 'Brightness'], ['dampingSource', 'Damping'],
  ['positionSource', 'Position'], ['spaceSource', 'Space'],
];
const SELECT = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';
const HUES = ['cyan', 'violet'] as const;
const noMarkerValue = () => 0;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const fmAmountLabel = (v: number) => elementsAmountLabel(v, 4);

export const ElementsControls: React.FC<ElementsControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const updateParam = useCallback((key: ElementsParamKey, value: number) => {
    onChange({ ...configRef.current, [key]: value });
  }, [onChange]);

  const merged = { ...DEFAULT_ELEMENTS, ...config };
  const plots = elementsPlots(merged, HUES.map((hue) => resolveColor(`var(--hue-${hue})`)));
  const knob = (key: ElementsParamKey, label: string, fmt: (v: number) => string = pct, title?: string, bipolar = false) => (
    <Knob key={key} value={merged[key]} min={0} max={1} onChange={(v) => updateParam(key, v)} label={label} bipolar={bipolar}
      defaultValue={DEFAULT_ELEMENTS[key]} paramKey={`elements.${key}`} formatValue={fmt} title={title} />
  );
  const amount = (key: ElementsParamKey, label: string) =>
    knob(key, `${label} Amount`, elementsAmountLabel, `${label} attenuverter: how far the ${label} jack moves the knob, either way`, true);
  const plot = (p: ElementsPlot) => (
    <div className="mb-2 max-w-md">
      <CurveCanvas curve={p.curve} series={p.series} readout={p.readout} accent={p.series[0]?.color ?? ''} get={noMarkerValue} />
    </div>
  );

  return (
    <div className="p-4 text-xs">
      <ParamSection title="Resonator Model" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap items-center gap-4">
          <CustomSelect value={String(Math.round(merged.model))} onChange={(v) => updateParam('model', Number(v))} options={MODEL_OPTIONS} className={SELECT} />
          <Toggle label="Ominous Voice" value={merged.easterEgg >= 0.5} onChange={(on) => updateParam('easterEgg', on ? 1 : 0)} />
        </div>
        <p className="text-[9px] font-mono text-text-muted mt-1">
          Ominous Voice is the module's hidden second voice (hold the button, on the module): two detuned oscillators into a filter, on the same knobs.
        </p>
      </ParamSection>
      <ParamSection title="Exciter" className="break-inside-avoid mb-3">
        {plot(plots.contour)}
        <div className="flex flex-wrap gap-3">
          {knob('contour', 'Contour', pct, 'Envelope shape of the bow and blow exciters')}
          {knob('bow', 'Bow')}{knob('blow', 'Blow')}{knob('strike', 'Strike')}
        </div>
        <div className="flex flex-wrap gap-3 mt-2">
          {knob('bowTimbre', 'Bow Timbre')}{knob('flow', 'Flow')}{knob('blowTimbre', 'Blow Timbre')}
          {knob('mallet', 'Mallet')}{knob('strikeTimbre', 'Strike Timbre')}
        </div>
      </ParamSection>
      <ParamSection title="Pitch" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">
          {knob('coarse', 'Coarse', elementsCoarseLabel)}
          {knob('fine', 'Fine', elementsFineLabel, undefined, true)}
          {knob('fmAmount', 'FM Amount', fmAmountLabel, 'Frequency modulation attenuverter', true)}
        </div>
      </ParamSection>
      <ParamSection title="Resonator" className="break-inside-avoid mb-3">
        {plot(plots.modes)}
        <div className="flex flex-wrap gap-3">
          {knob('geometry', 'Geometry')}{knob('brightness', 'Brightness')}{knob('damping', 'Damping')}
          {knob('position', 'Position')}{knob('space', 'Space')}
        </div>
      </ParamSection>
      <ParamSection title="Modulation Amounts" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">
          {amount('bowTimbreAmount', 'Bow Timbre')}{amount('flowAmount', 'Flow')}{amount('blowTimbreAmount', 'Blow Timbre')}
          {amount('malletAmount', 'Mallet')}{amount('strikeTimbreAmount', 'Strike Timbre')}
        </div>
        <div className="flex flex-wrap gap-3 mt-2">
          {amount('geometryAmount', 'Geometry')}{amount('brightnessAmount', 'Brightness')}{amount('dampingAmount', 'Damping')}
          {amount('positionAmount', 'Position')}{amount('spaceAmount', 'Space')}
        </div>
      </ParamSection>
      <ParamSection title="Control Voltage Jacks" className="break-inside-avoid mb-3">
        {plot(plots.oscillator)}
        <div className="grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1 mb-2 max-w-md text-[10px] font-mono text-text-secondary">
          {JACKS.map(([key, label]) => (
            <React.Fragment key={key}>
              <span>{label}</span>
              <CustomSelect value={String(Math.round(merged[key]))} onChange={(v) => updateParam(key, Number(v))} options={SOURCE_OPTIONS} className={SELECT} />
            </React.Fragment>
          ))}
        </div>
        <p className="text-[9px] font-mono text-text-muted mb-2">
          Strength unpatched plays every note at full strength, as on the module.
        </p>
        <div className="flex flex-wrap gap-3">
          {knob('lfoRate', 'Oscillator Rate', elementsLfoRateLabel, 'Internal low frequency oscillator rate')}
          {knob('modulationDepth', 'Depth', pct, 'Level of every patched source')}
        </div>
      </ParamSection>
      <ParamSection title="Output" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3">{knob('volume', 'Volume')}</div>
      </ParamSection>
      <p className="text-[9px] font-mono text-text-muted">Mutable Instruments Elements by Emilie Gillet (MIT)</p>
    </div>
  );
};

export default ElementsControls;
