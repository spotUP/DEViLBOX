/** The editor of the pedals in engine/effects/pedals.ts and of Pitch and Formant: every control of the open one, from its table. */
import React from 'react';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { useEffectAnalyser } from '@hooks/useEffectAnalyser';
import { PEDALS, type Pedal, type PedalType } from '@engine/effects/pedals';
import { PITCH_FORMANT } from '@engine/effects/pitchFormant';
import { EffectOscilloscope } from '../EffectVisualizer';
import { SectionHeader, getParam, type VisualEffectEditorProps } from './shared';

/** Apart from the knobs: it draws 30 times a second. */
const PedalScope: React.FC<{ effectId: string }> = ({ effectId }) => {
  const { pre, post } = useEffectAnalyser(effectId, 'waveform');
  return <EffectOscilloscope pre={pre} post={post} color="var(--color-accent)" />;
};

const text = (unit: string, range: number) => (v: number): string => {
  const number = range <= 10 ? v.toFixed(2) : range <= 40 ? v.toFixed(1) : String(Math.round(v));
  return unit === '%' || unit === '°' ? `${number}${unit}` : unit ? `${number} ${unit}` : number;
};

export const PedalEditor: React.FC<VisualEffectEditorProps> = ({ effect, onUpdateParameter, onUpdateWet }) => {
  const pedal: Omit<Pedal, 'kind'> = effect.type === 'PitchFormant' ? PITCH_FORMANT : PEDALS[effect.type as PedalType];
  return (
    <div className="space-y-4">
      <PedalScope effectId={effect.id} />
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary shadow-inner-dark">
        <SectionHeader size="lg" tone="primary" title={pedal.name} />
        <div className="flex flex-wrap justify-center items-end gap-6">
          {pedal.params.map((p) => (p.step ? (
            <Toggle key={p.key} label={p.label} value={getParam(effect, p.key, p.def) >= 0.5} onChange={(on) => onUpdateParameter(p.key, on ? 1 : 0)} />
          ) : (
            <Knob key={p.key} value={getParam(effect, p.key, p.def)} min={p.min} max={p.max} defaultValue={p.def} label={p.label} tone="primary"
              unit={p.unit} logarithmic={p.log} bipolar={p.min === -p.max} paramKey={`${pedal.prefix}.${p.key}`}
              formatValue={text(p.unit, p.max - p.min)} onChange={(v) => onUpdateParameter(p.key, v)} />
          )))}
          <Knob value={effect.wet} min={0} max={100} onChange={onUpdateWet} label="Mix" tone="neutral" formatValue={(v) => `${Math.round(v)}%`} />
        </div>
        <p className="mt-3 text-center text-[10px] text-text-muted">{pedal.credit}</p>
      </section>
    </div>
  );
};
