/**
 * ElementsHardwareUI.tsx - Mutable Instruments Elements faceplate (design: Emilie Gillet, MIT).
 * Layout follows the module: exciter section (Contour, Bow, Blow, Strike and their timbre pots), the
 * Coarse/Fine pitch pots, the resonator section (Geometry, Brightness, Damping, Position, Space), the
 * resonator model selection the module hides behind PLAY (three LEDs), then our output volume.
 * Edits the same instrument.elements config as ElementsControls.
 */
import React, { useEffect, useRef } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { DEFAULT_ELEMENTS, ELEMENTS_MODEL_NAMES, elementsCoarseLabel, type ElementsConfig } from '@/engine/elements/ElementsSynth';
import { Knob } from '@components/controls/Knob';
import { Button } from '@components/ui/Button';

const pct = (v: number) => `${Math.round(v * 100)}%`;
const fineLabel = (v: number) => `${v >= 0.5 ? '+' : ''}${Math.round((v - 0.5) * 200)} ct`;

export interface ElementsFaceplateProps {
  config: ElementsConfig;
  onChange: (key: keyof ElementsConfig, value: number) => void;
}

/** The panel itself, store-free so tests and the store adapter share it. */
export const ElementsFaceplate: React.FC<ElementsFaceplateProps> = ({ config, onChange }) => {
  const model = Math.max(0, Math.min(ELEMENTS_MODEL_NAMES.length - 1, Math.round(config.model)));
  const knob = (key: keyof ElementsConfig, label: string, size: 'sm' | 'md' | 'lg', fmt: (v: number) => string = pct, title?: string) => (
    <Knob
      value={config[key]}
      min={0}
      max={1}
      onChange={(v) => onChange(key, v)}
      label={label}
      size={size}
      defaultValue={DEFAULT_ELEMENTS[key]}
      paramKey={`elements.${key}`}
      formatValue={fmt}
      title={title}
    />
  );

  return (
    <div className="elements-panel inline-flex flex-col gap-3 p-4 bg-dark-bgSecondary border border-dark-border rounded font-mono text-text-primary">
      <div className="flex items-baseline justify-between gap-4">
        <span className="text-base text-text-primary">Elements</span>
        <span className="text-[10px] text-text-muted">Modal Synthesis Voice</span>
      </div>

      <div className="flex gap-6">
        <div className="flex flex-col gap-3">
          <span className="text-[9px] text-text-secondary">Exciter</span>
          <div className="flex gap-3">
            {knob('contour', 'Contour', 'lg', pct, 'Envelope shape, attack-decay to attack-release')}
            {knob('bow', 'Bow', 'md')}
            {knob('blow', 'Blow', 'md')}
            {knob('strike', 'Strike', 'md')}
          </div>
          <div className="flex gap-3">
            {knob('bowTimbre', 'Bow Timbre', 'sm')}
            {knob('flow', 'Flow', 'sm', pct, 'Blow exciter air flow')}
            {knob('blowTimbre', 'Blow Timbre', 'sm')}
            {knob('mallet', 'Mallet', 'sm', pct, 'Strike exciter mallet and sample')}
            {knob('strikeTimbre', 'Strike Timbre', 'sm')}
          </div>
          <div className="flex gap-3">
            {knob('coarse', 'Coarse', 'md', elementsCoarseLabel)}
            {knob('fine', 'Fine', 'sm', fineLabel)}
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <span className="text-[9px] text-text-secondary">Resonator</span>
          <div className="flex gap-3">
            {knob('geometry', 'Geometry', 'lg')}
            {knob('brightness', 'Brightness', 'lg')}
          </div>
          <div className="flex gap-3">
            {knob('damping', 'Damping', 'md')}
            {knob('position', 'Position', 'md')}
            {knob('space', 'Space', 'md', pct, 'Stereo width, reverb above half')}
          </div>
          <div className="flex items-center gap-3">
            <Button variant="default" size="sm" title="Next resonator model"
              onClick={() => onChange('model', (model + 1) % ELEMENTS_MODEL_NAMES.length)}>Model</Button>
            <div className="flex flex-col gap-1" role="radiogroup" aria-label="Resonator Model">
              {ELEMENTS_MODEL_NAMES.map((name, i) => (
                <button key={name} type="button" role="radio" aria-checked={i === model} aria-label={name}
                  onClick={() => onChange('model', i)} className="flex items-center gap-2 text-left">
                  <span className={`w-2.5 h-2.5 rounded-full ${i === model ? 'bg-accent-success' : 'bg-dark-bgTertiary'}`} />
                  <span className={`text-[9px] ${i === model ? 'text-text-primary' : 'text-text-muted'}`}>{name}</span>
                </button>
              ))}
            </div>
            {knob('volume', 'Volume', 'sm')}
          </div>
        </div>
      </div>

      <span className="text-[9px] text-text-muted">Mutable Instruments Elements by Emilie Gillet (MIT)</span>
    </div>
  );
};

export const ElementsHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const stored = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.elements);
  const updateInstrument = useInstrumentStore(s => s.updateInstrument);
  const config: ElementsConfig = { ...DEFAULT_ELEMENTS, ...stored };
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });

  const onChange = (key: keyof ElementsConfig, value: number) => {
    if (instrumentId !== undefined) updateInstrument(instrumentId, { elements: { ...configRef.current, [key]: value } });
  };

  return <ElementsFaceplate config={config} onChange={onChange} />;
};

export default ElementsHardwareUI;
