/**
 * RingsControls.tsx - Rings resonator edit view: model, polyphony and effect pickers plus one knob per parameter.
 * Parameter order and ranges: src/engine/rings/RingsSynth.ts (RingsParam).
 */

import React, { useRef, useEffect, useCallback } from 'react';
import {
  DEFAULT_RINGS, RINGS_FX_NAMES, RINGS_MODEL_NAMES, RINGS_POLYPHONY_NAMES, ringsFrequencyLabel, type RingsConfig,
} from '@/engine/rings/RingsSynth';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';

export interface RingsControlsProps {
  config: Partial<RingsConfig>;
  onChange: (updates: Partial<RingsConfig>) => void;
}

const options = (names: readonly string[]) => names.map((name, i) => ({ value: String(i), label: name }));
const pct = (v: number) => `${Math.round(v * 100)}%`;
const HEADING = 'text-[10px] font-mono text-text-muted mb-2 border-b border-dark-border pb-1';
const SELECT = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';

export const RingsControls: React.FC<RingsControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const updateParam = useCallback((key: keyof RingsConfig, value: number) => {
    onChange({ ...configRef.current, [key]: value });
  }, [onChange]);

  const merged = { ...DEFAULT_RINGS, ...config };
  const knob = (key: keyof RingsConfig, label: string, fmt: (v: number) => string = pct) => (
    <Knob key={key} value={merged[key]} min={0} max={1} onChange={(v) => updateParam(key, v)} label={label}
      defaultValue={DEFAULT_RINGS[key]} paramKey={`rings.${key}`} formatValue={fmt} />
  );

  return (
    <div className="p-4 space-y-4 text-xs">
      <div className="flex flex-wrap gap-3">
        <div>
          <h3 className={HEADING}>Resonator Model</h3>
          <CustomSelect value={String(Math.round(merged.model))} onChange={(v) => updateParam('model', Number(v))}
            options={options(RINGS_MODEL_NAMES)} className={SELECT} />
        </div>
        <div>
          <h3 className={HEADING}>Polyphony</h3>
          <CustomSelect value={String(Math.round(merged.polyphony))} onChange={(v) => updateParam('polyphony', Number(v))}
            options={options(RINGS_POLYPHONY_NAMES)} className={SELECT} />
        </div>
        {Math.round(merged.model) === RINGS_MODEL_NAMES.length - 1 && (
          <div>
            <h3 className={HEADING}>Disastrous Peace Effect</h3>
            <CustomSelect value={String(Math.round(merged.fx))} onChange={(v) => updateParam('fx', Number(v))}
              options={options(RINGS_FX_NAMES)} className={SELECT} />
          </div>
        )}
      </div>
      <div>
        <h3 className={HEADING}>Resonator</h3>
        <div className="flex flex-wrap gap-3">
          {knob('frequency', 'Frequency', ringsFrequencyLabel)}{knob('structure', 'Structure')}
          {knob('brightness', 'Brightness')}{knob('damping', 'Damping')}{knob('position', 'Position')}
        </div>
      </div>
      <div>
        <h3 className={HEADING}>Output</h3>
        <div className="flex flex-wrap gap-3">{knob('volume', 'Volume')}</div>
      </div>
      <p className="text-[9px] font-mono text-text-muted">Mutable Instruments Rings by Emilie Gillet (MIT)</p>
    </div>
  );
};

export default RingsControls;
