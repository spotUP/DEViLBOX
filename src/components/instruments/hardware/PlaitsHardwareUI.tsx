/**
 * PlaitsHardwareUI.tsx - Mutable Instruments Plaits faceplate (design: Emilie Gillet, MIT).
 * Layout follows the module: engine and bank buttons over the 8-LED engine column, the big Frequency and
 * Harmonics knobs, Timbre and Morph, the three attenuverters, then the hidden LPG settings and our output.
 * Edits the same instrument.plaits config as PlaitsControls.
 */
import React, { useEffect, useRef } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import {
  DEFAULT_PLAITS, PLAITS_BANK_NAMES, PLAITS_ENGINE_CONTROLS, PLAITS_ENGINE_NAMES,
  plaitsAmountLabel, plaitsFrequencyLabel, type PlaitsConfig,
} from '@/engine/plaits/PlaitsSynth';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { Button } from '@components/ui/Button';

const ROWS = 8;
/** Bank LED colours: the module lights the Plaits 1.2 bank orange, the pitched bank green, the noise bank red. */
const BANK_LED = ['bg-accent-warning', 'bg-accent-success', 'bg-accent-error'] as const;

const pct = (v: number) => `${Math.round(v * 100)}%`;

export interface PlaitsFaceplateProps {
  config: PlaitsConfig;
  onChange: (key: keyof PlaitsConfig, value: number) => void;
}

/** The panel itself, store-free so tests and the store adapter share it. */
export const PlaitsFaceplate: React.FC<PlaitsFaceplateProps> = ({ config, onChange }) => {
  const engine = Math.max(0, Math.min(PLAITS_ENGINE_NAMES.length - 1, Math.round(config.engine)));
  const bank = Math.floor(engine / ROWS);
  const row = engine % ROWS;
  const [harmonicsLabel, timbreLabel, morphLabel] = PLAITS_ENGINE_CONTROLS[engine];

  const knob = (key: keyof PlaitsConfig, label: string, size: 'sm' | 'md' | 'lg', fmt: (v: number) => string, title?: string, bipolar = false) => (
    <Knob
      value={config[key]}
      min={0}
      max={1}
      onChange={(v) => onChange(key, v)}
      label={label}
      size={size}
      bipolar={bipolar}
      defaultValue={DEFAULT_PLAITS[key]}
      paramKey={`plaits.${key}`}
      formatValue={fmt}
      title={title}
    />
  );

  return (
    <div className="plaits-panel inline-flex flex-col gap-3 p-4 bg-dark-bgSecondary border border-dark-border rounded font-mono text-text-primary">
      <div className="flex items-baseline justify-between gap-4">
        <span className="text-base text-text-primary">Plaits</span>
        <span className="text-[10px] text-text-muted">Macro Oscillator 2</span>
      </div>

      <div className="flex gap-4">
        <div className="flex flex-col items-center gap-2">
          <div className="flex gap-1">
            <Button variant="default" size="sm" title="Next engine in this bank"
              onClick={() => onChange('engine', bank * ROWS + ((row + 1) % ROWS))}>Engine</Button>
            <Button variant="default" size="sm" title="Same row in the next bank"
              onClick={() => onChange('engine', ((bank + 1) % PLAITS_BANK_NAMES.length) * ROWS + row)}>Bank</Button>
          </div>
          <div className="flex flex-col gap-1" role="radiogroup" aria-label="Engine">
            {Array.from({ length: ROWS }, (_, r) => {
              const idx = bank * ROWS + r;
              return (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={r === row}
                  aria-label={PLAITS_ENGINE_NAMES[idx]}
                  title={PLAITS_ENGINE_NAMES[idx]}
                  onClick={() => onChange('engine', idx)}
                  className="flex items-center gap-2 text-left"
                >
                  <span className={`w-2.5 h-2.5 rounded-full ${r === row ? BANK_LED[bank] : 'bg-dark-bgTertiary'}`} />
                  <span className={`text-[9px] ${r === row ? 'text-text-primary' : 'text-text-muted'}`}>{PLAITS_ENGINE_NAMES[idx]}</span>
                </button>
              );
            })}
          </div>
          <span className="text-[9px] text-text-secondary">{PLAITS_BANK_NAMES[bank]}</span>
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex gap-4">
            {knob('frequency', 'Frequency', 'lg', plaitsFrequencyLabel)}
            {knob('harmonics', 'Harmonics', 'lg', pct, harmonicsLabel)}
          </div>
          <div className="flex gap-4">
            {knob('timbre', 'Timbre', 'md', pct, timbreLabel)}
            {knob('morph', 'Morph', 'md', pct, morphLabel)}
          </div>
          <div className="flex gap-3">
            {knob('timbreAmount', 'Timbre Amount', 'sm', plaitsAmountLabel, 'Timbre attenuverter', true)}
            {knob('fmAmount', 'FM Amount', 'sm', plaitsAmountLabel, 'Frequency modulation attenuverter', true)}
            {knob('morphAmount', 'Morph Amount', 'sm', plaitsAmountLabel, 'Morph attenuverter', true)}
          </div>
          <div className="text-[9px] text-text-muted leading-tight">
            Harmonics: {harmonicsLabel}<br />Timbre: {timbreLabel}<br />Morph: {morphLabel}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3 border-t border-dark-border pt-3">
        {knob('decay', 'Decay', 'sm', pct, 'Internal envelope and low pass gate decay')}
        {knob('lpgColour', 'Gate Colour', 'sm', pct, 'Low pass gate response: amplifier to filter')}
        {knob('auxMix', 'Aux Mix', 'sm', pct, 'Blend of the OUT and AUX outputs')}
        {knob('release', 'Release', 'sm', pct)}
        {knob('volume', 'Volume', 'sm', pct)}
        <div className="flex flex-col gap-1">
          <Toggle label="Trigger" value={config.triggerPatched >= 0.5} onChange={(on) => onChange('triggerPatched', on ? 1 : 0)} />
          <Toggle label="Level" value={config.levelPatched >= 0.5} onChange={(on) => onChange('levelPatched', on ? 1 : 0)} />
        </div>
      </div>

      <span className="text-[9px] text-text-muted">Mutable Instruments Plaits by Emilie Gillet (MIT)</span>
    </div>
  );
};

export const PlaitsHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const stored = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.plaits);
  const updateInstrument = useInstrumentStore(s => s.updateInstrument);
  const config: PlaitsConfig = { ...DEFAULT_PLAITS, ...stored };
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });

  const onChange = (key: keyof PlaitsConfig, value: number) => {
    if (instrumentId !== undefined) updateInstrument(instrumentId, { plaits: { ...configRef.current, [key]: value } });
  };

  return <PlaitsFaceplate config={config} onChange={onChange} />;
};

export default PlaitsHardwareUI;
