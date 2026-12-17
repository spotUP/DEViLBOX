/**
 * RingsHardwareUI.tsx - Mutable Instruments Rings faceplate (design: Emilie Gillet, MIT).
 * Layout follows the module: Polyphony and Resonator buttons with their LEDs, the big Frequency and Structure
 * knobs, Brightness, Damping and Position, then the Disastrous Peace effect and our output volume.
 * Edits the same instrument.rings config as RingsControls.
 */
import React, { useEffect, useRef } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import {
  DEFAULT_RINGS, RINGS_FX_NAMES, RINGS_MODEL_NAMES, RINGS_POLYPHONY_NAMES, ringsFrequencyLabel, type RingsConfig,
} from '@/engine/rings/RingsSynth';
import { Knob } from '@components/controls/Knob';
import { Button } from '@components/ui/Button';

/** LED colours: the module shows its choices as green, yellow, red. */
const LED = ['bg-accent-success', 'bg-accent-warning', 'bg-accent-error'] as const;
const pct = (v: number) => `${Math.round(v * 100)}%`;

export interface RingsFaceplateProps {
  config: RingsConfig;
  onChange: (key: keyof RingsConfig, value: number) => void;
}

const LedList: React.FC<{ names: readonly string[]; active: number; label: string; onPick: (i: number) => void }> = ({ names, active, label, onPick }) => (
  <div className="flex flex-col gap-1" role="radiogroup" aria-label={label}>
    {names.map((name, i) => (
      <button key={name} type="button" role="radio" aria-checked={i === active} aria-label={name}
        onClick={() => onPick(i)} className="flex items-center gap-2 text-left">
        <span className={`w-2.5 h-2.5 rounded-full ${i === active ? LED[i % 3] : 'bg-dark-bgTertiary'}`} />
        <span className={`text-[9px] ${i === active ? 'text-text-primary' : 'text-text-muted'}`}>{name}</span>
      </button>
    ))}
  </div>
);

/** The panel itself, store-free so tests and the store adapter share it. */
export const RingsFaceplate: React.FC<RingsFaceplateProps> = ({ config, onChange }) => {
  const model = Math.max(0, Math.min(RINGS_MODEL_NAMES.length - 1, Math.round(config.model)));
  const poly = Math.max(0, Math.min(RINGS_POLYPHONY_NAMES.length - 1, Math.round(config.polyphony)));
  const fx = Math.max(0, Math.min(RINGS_FX_NAMES.length - 1, Math.round(config.fx)));
  const knob = (key: keyof RingsConfig, label: string, size: 'sm' | 'md' | 'lg', fmt: (v: number) => string = pct) => (
    <Knob
      value={config[key]}
      min={0}
      max={1}
      onChange={(v) => onChange(key, v)}
      label={label}
      size={size}
      defaultValue={DEFAULT_RINGS[key]}
      paramKey={`rings.${key}`}
      formatValue={fmt}
    />
  );

  return (
    <div className="rings-panel inline-flex flex-col gap-3 p-4 bg-dark-bgSecondary border border-dark-border rounded font-mono text-text-primary">
      <div className="flex items-baseline justify-between gap-4">
        <span className="text-base text-text-primary">Rings</span>
        <span className="text-[10px] text-text-muted">Resonator</span>
      </div>

      <div className="flex gap-6">
        <div className="flex flex-col gap-2">
          <Button variant="default" size="sm" title="Number of voices"
            onClick={() => onChange('polyphony', (poly + 1) % RINGS_POLYPHONY_NAMES.length)}>Polyphony</Button>
          <LedList names={RINGS_POLYPHONY_NAMES} active={poly} label="Polyphony" onPick={(i) => onChange('polyphony', i)} />
          <Button variant="default" size="sm" title="Next resonator model"
            onClick={() => onChange('model', (model + 1) % RINGS_MODEL_NAMES.length)}>Resonator</Button>
          <LedList names={RINGS_MODEL_NAMES} active={model} label="Resonator Model" onPick={(i) => onChange('model', i)} />
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex gap-4">
            {knob('frequency', 'Frequency', 'lg', ringsFrequencyLabel)}
            {knob('structure', 'Structure', 'lg')}
          </div>
          <div className="flex gap-4">
            {knob('brightness', 'Brightness', 'md')}
            {knob('damping', 'Damping', 'md')}
            {knob('position', 'Position', 'md')}
          </div>
          <div className="flex items-start gap-4 border-t border-dark-border pt-3">
            {model === RINGS_MODEL_NAMES.length - 1 && (
              <LedList names={RINGS_FX_NAMES} active={fx} label="Disastrous Peace Effect" onPick={(i) => onChange('fx', i)} />
            )}
            {knob('volume', 'Volume', 'sm')}
          </div>
        </div>
      </div>

      <span className="text-[9px] text-text-muted">Mutable Instruments Rings by Emilie Gillet (MIT)</span>
    </div>
  );
};

export const RingsHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const stored = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.rings);
  const updateInstrument = useInstrumentStore(s => s.updateInstrument);
  const config: RingsConfig = { ...DEFAULT_RINGS, ...stored };
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });

  const onChange = (key: keyof RingsConfig, value: number) => {
    if (instrumentId !== undefined) updateInstrument(instrumentId, { rings: { ...configRef.current, [key]: value } });
  };

  return <RingsFaceplate config={config} onChange={onChange} />;
};

export default RingsHardwareUI;
