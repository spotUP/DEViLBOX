/**
 * ElementsControls.tsx - Elements modal voice edit view: model picker plus one knob per parameter.
 * Parameter order and ranges: src/engine/elements/ElementsSynth.ts (ElementsParam).
 */

import React, { useRef, useEffect, useCallback } from 'react';
import { DEFAULT_ELEMENTS, ELEMENTS_MODEL_NAMES, elementsCoarseLabel, type ElementsConfig } from '@/engine/elements/ElementsSynth';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';

export interface ElementsControlsProps {
  config: Partial<ElementsConfig>;
  onChange: (updates: Partial<ElementsConfig>) => void;
}

const MODEL_OPTIONS = ELEMENTS_MODEL_NAMES.map((name, i) => ({ value: String(i), label: name }));
const pct = (v: number) => `${Math.round(v * 100)}%`;
const HEADING = 'text-[10px] font-mono text-text-muted mb-2 border-b border-dark-border pb-1';

export const ElementsControls: React.FC<ElementsControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const updateParam = useCallback((key: keyof ElementsConfig, value: number) => {
    onChange({ ...configRef.current, [key]: value });
  }, [onChange]);

  const merged = { ...DEFAULT_ELEMENTS, ...config };
  const knob = (key: keyof ElementsConfig, label: string, fmt: (v: number) => string = pct) => (
    <Knob key={key} value={merged[key]} min={0} max={1} onChange={(v) => updateParam(key, v)} label={label}
      defaultValue={DEFAULT_ELEMENTS[key]} paramKey={`elements.${key}`} formatValue={fmt} />
  );

  return (
    <div className="p-4 space-y-4 text-xs">
      <div>
        <h3 className={HEADING}>Resonator Model</h3>
        <CustomSelect value={String(Math.round(merged.model))} onChange={(v) => updateParam('model', Number(v))} options={MODEL_OPTIONS}
          className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1" />
      </div>
      <div>
        <h3 className={HEADING}>Exciter</h3>
        <div className="flex flex-wrap gap-3">
          {knob('contour', 'Contour')}{knob('bow', 'Bow')}{knob('blow', 'Blow')}{knob('strike', 'Strike')}
        </div>
        <div className="flex flex-wrap gap-3 mt-2">
          {knob('bowTimbre', 'Bow Timbre')}{knob('flow', 'Flow')}{knob('blowTimbre', 'Blow Timbre')}
          {knob('mallet', 'Mallet')}{knob('strikeTimbre', 'Strike Timbre')}
        </div>
      </div>
      <div>
        <h3 className={HEADING}>Pitch</h3>
        <div className="flex flex-wrap gap-3">{knob('coarse', 'Coarse', elementsCoarseLabel)}{knob('fine', 'Fine')}</div>
      </div>
      <div>
        <h3 className={HEADING}>Resonator</h3>
        <div className="flex flex-wrap gap-3">
          {knob('geometry', 'Geometry')}{knob('brightness', 'Brightness')}{knob('damping', 'Damping')}
          {knob('position', 'Position')}{knob('space', 'Space')}
        </div>
      </div>
      <div>
        <h3 className={HEADING}>Output</h3>
        <div className="flex flex-wrap gap-3">{knob('volume', 'Volume')}</div>
      </div>
      <p className="text-[9px] font-mono text-text-muted">Mutable Instruments Elements by Emilie Gillet (MIT)</p>
    </div>
  );
};

export default ElementsControls;
