/**
 * Bbe362Editor.tsx - the editor of the BBE 362 effect of the lemus project: the drawn rack front, or every parameter as a
 * design-system control. Both write the same stored parameters; names and ranges come from BBE362_PARAMS.
 *
 * Reference: thoughts/shared/research/lemus-bbe362-parameter-audit-2026-12-28.md
 */
import React from 'react';
import { useEffectAnalyser } from '@hooks/useEffectAnalyser';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { BBE362_FUNCTION, BBE362_PARAMS, type Bbe362ParamKey } from '@engine/lemus/lemusEffects';
import { DEVILBOX_SOURCE_URL, LEMUS_SOURCE_URL } from '@engine/lemus/lemusSource';
import { EffectOscilloscope } from '../EffectVisualizer';
import { Bbe362Faceplate, bbe362Text } from '../hardware/Bbe362Faceplate';
import { useBbe362Lamps } from '../hardware/useBbe362Lamps';
import { SectionHeader, type VisualEffectEditorProps } from './shared';
import { MODULE_COLOR, useModule } from './useModule';

const LINK = 'text-accent-primary underline';

/** Apart from the editor: the scope draws 30 times a second, the controls need not. */
const Scope: React.FC<{ effectId: string }> = ({ effectId }) => {
  const { pre, post } = useEffectAnalyser(effectId, 'waveform');
  return <EffectOscilloscope pre={pre} post={post} color={MODULE_COLOR} />;
};

const Lamp: React.FC<{ label: string; color: string; level: number }> = ({ label, color, level }) => (
  <span className="flex items-center gap-1 text-[10px] text-text-secondary" data-lamp={label} data-level={level}>
    <span className="relative inline-block w-2 h-2 rounded-full bg-dark-bgTertiary border border-dark-borderLight">
      <span className={`absolute inset-0 rounded-full ${color}`} style={{ opacity: level }} />
    </span>
    {label}
  </span>
);

const Lamps: React.FC<{ effectId: string }> = ({ effectId }) => {
  const lamps = useBbe362Lamps(effectId);
  return (
    <div className="flex items-center gap-3">
      <Lamp label="Clip A" color="bg-accent-error" level={lamps.clipA} />
      <Lamp label="Clip B" color="bg-accent-error" level={lamps.clipB} />
      <Lamp label="Function Lamp" color={lamps.functionIn ? 'bg-accent-success' : 'bg-accent-error'} level={lamps.functionIn || lamps.functionOut ? 1 : 0} />
    </div>
  );
};

export const Bbe362Editor: React.FC<VisualEffectEditorProps> = (props) => {
  const m = useModule<Bbe362ParamKey>(props, 'bbe362', BBE362_PARAMS, []);
  const processing = m.get('function') > 0.5;
  return (
    <div className="flex flex-col items-center space-y-4 w-full">
      <Scope effectId={props.effect.id} />
      <section className="flex flex-col gap-3 rounded-xl p-4 border border-dark-border bg-dark-bgSecondary shadow-inner-dark w-full min-w-0">
        <SectionHeader size="lg" color={MODULE_COLOR} title="BBE 362" />
        {m.plate ? <Bbe362Faceplate effectId={props.effect.id} get={m.get} set={m.set} /> : (
          <>
            <div className="flex flex-wrap items-center justify-center gap-6">
              {m.knob('lo', bbe362Text.lo)}{m.knob('process', bbe362Text.process)}{m.knob('input', bbe362Text.input)}
              <Toggle
                label="Function" value={processing} onChange={(on) => m.set('function', on ? 1 : 0)} color={MODULE_COLOR}
                title={`Function: ${BBE362_FUNCTION[processing ? 1 : 0]}`}
              />
              <Toggle label="Power" value={m.get('power') > 0.5} onChange={(on) => m.set('power', on ? 1 : 0)} color={MODULE_COLOR} />
            </div>
            <div className="flex justify-center"><Lamps effectId={props.effect.id} /></div>
          </>
        )}
        <div className="flex flex-wrap items-center justify-center gap-4">
          {m.viewButton}
          <Knob
            value={props.effect.wet} min={0} max={100} onChange={props.onUpdateWet} label="Mix" color={MODULE_COLOR}
            formatValue={(v) => `${Math.round(v)}%`}
          />
        </div>
        <p className="text-[10px] text-text-muted">
          BBE 362 circuit emulation from the{' '}
          <a className={LINK} href={LEMUS_SOURCE_URL} target="_blank" rel="noreferrer">lemus source</a>, licence AGPL-3.0.
          DEViLBOX runs it unchanged; the source of DEViLBOX is open too:{' '}
          <a className={LINK} href={DEVILBOX_SOURCE_URL} target="_blank" rel="noreferrer">DEViLBOX source</a>.
          Not affiliated with BBE Sound.
        </p>
      </section>
    </div>
  );
};
