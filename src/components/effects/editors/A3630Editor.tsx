/**
 * A3630Editor.tsx - the editor of the Alesis 3630 of the lemus project: the unit's own front and rear panel (upstream's, as
 * wasm), or every parameter as a design-system control. Both write the same stored parameters; names and ranges come from src/engine/lemus/a3630.ts.
 *
 * Reference: thoughts/shared/research/lemus-a3630-parameter-audit-2026-12-28.md
 */
import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { CustomSelect } from '@components/common/CustomSelect';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { useTrackerStore } from '@stores/useTrackerStore';
import {
  A3630_CHANNELS, A3630_KNOBS, A3630_LEVEL_DB, A3630_LINK, A3630_PARAMS, A3630_REDUCTION_DB, A3630_SWITCHES, a3630Lamps, a3630Text,
  type A3630Channel, type A3630ParamKey,
} from '@engine/lemus/a3630';
import { sidechainKeyOptions } from '../sidechainKeyOptions';
import { A3630Panel } from '../hardware/LemusEffectPanel';
import { useLemusEffectLevels } from '../hardware/useLemusEffectLamps';
import { LemusCredit } from './LemusCredit';
import { LemusScope } from './LemusScope';
import { SectionHeader, getParam, type VisualEffectEditorProps } from './shared';
import { MODULE_COLOR, useModule } from './useModule';

const Row: React.FC<{ name: string; lamps: ReadonlyArray<readonly [label: string, level: number, color: string]> }> = ({ name, lamps }) => (
  <div className="flex items-center gap-1 text-[10px] text-text-secondary">
    <span className="w-24">{name}</span>
    {lamps.map(([label, level, color]) => (
      <span key={label} className="relative inline-block w-2 h-2 rounded-full bg-dark-bgTertiary border border-dark-borderLight" title={label} data-lamp={`${name} ${label}`} data-level={level}>
        <span className={`absolute inset-0 rounded-full ${color}`} style={{ opacity: level }} />
      </span>
    ))}
  </div>
);

const Lamps: React.FC<{ effectId: string; channel: A3630Channel }> = ({ effectId, channel }) => {
  const lamps = a3630Lamps(useLemusEffectLevels(effectId), channel);
  const levelColor = (i: number) => (i < 6 ? 'bg-accent-success' : i < 9 ? 'bg-accent-warning' : 'bg-accent-error');
  return (
    <div className="flex flex-col gap-1">
      <Row name="Gain Reduction" lamps={A3630_REDUCTION_DB.map((db, i) => [`${db} dB`, lamps.reduction[i], 'bg-accent-error'] as const).reverse()} />
      <Row name="Input or Output" lamps={A3630_LEVEL_DB.map((db, i) => [`${db} dB`, lamps.level[i], levelColor(i)] as const)} />
      <Row name="Gate" lamps={[['Open', lamps.open, 'bg-accent-success'], ['Close', lamps.close, 'bg-accent-error']]} />
    </div>
  );
};

export const A3630Editor: React.FC<VisualEffectEditorProps> = (props) => {
  const { effect, onUpdateParameter } = props;
  const m = useModule<A3630ParamKey>(props, 'a3630', A3630_PARAMS, [], true);
  const channelCount = useTrackerStore((s) => s.patterns[0]?.channels.length ?? 8);
  const channelNames = useTrackerStore(useShallow((s) => s.patterns[0]?.channels.map((ch, i) => ch.name || `CH ${i + 1}`) ?? []));
  const linked = m.get('link') > 0.5;
  const toggle = (key: A3630ParamKey, label: string, names: readonly [string, string]) => (
    <Toggle key={key} label={label} value={m.get(key) > 0.5} onChange={(on) => m.set(key, on ? 1 : 0)} color={MODULE_COLOR} title={`${label}: ${names[m.get(key) > 0.5 ? 1 : 0]}`} />
  );
  return (
    <div className="flex flex-col items-center space-y-4 w-full">
      <LemusScope effectId={effect.id} />
      <section ref={m.frame} className="flex flex-col gap-3 rounded-xl p-4 border border-dark-border bg-dark-bgSecondary shadow-inner-dark w-full min-w-0">
        {!m.bare && <SectionHeader size="lg" color={MODULE_COLOR} title="Alesis 3630" />}
        {m.plate ? <A3630Panel key={effect.id} effect={effect} set={m.set} /> : (
          <>
            {A3630_CHANNELS.map((channel) => (
              <div key={channel} className="flex flex-col gap-2 border-b border-dark-border pb-3">
                <span className="text-[11px] text-text-secondary">
                  {`Channel ${channel.toUpperCase()}, ${channel === 'a' ? 'left' : 'right'}`}{channel === 'b' && linked && ': Stereo Link is in, channel A sets both'}
                </span>
                <div className="flex flex-wrap items-end gap-4">
                  {A3630_KNOBS.map(({ name }) => m.knob(`${channel}_${name}`, (v) => a3630Text(name, v)))}
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  {A3630_SWITCHES.map(({ name, names }) => toggle(`${channel}_${name}`, A3630_PARAMS.find((p) => p.key === `${channel}_${name}`)!.label, names))}
                </div>
                <Lamps effectId={effect.id} channel={channel} />
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-6">
              {toggle('link', 'Stereo Link', A3630_LINK)}
            </div>
          </>
        )}
        <div className="flex flex-wrap items-center justify-center gap-4">
          {m.viewButton}
          <label className="text-[10px] text-text-secondary">Side chain key
            <CustomSelect
              value={String(Math.round(getParam(effect, 'sidechainSource', -1)))} options={sidechainKeyOptions(channelCount, channelNames)}
              onChange={(v) => onUpdateParameter('sidechainSource', Number(v))}
            />
          </label>
          <Knob
            value={effect.wet} min={0} max={100} onChange={props.onUpdateWet} label="Mix" color={MODULE_COLOR}
            formatValue={(v) => `${Math.round(v)}%`}
          />
        </div>
        <p className="text-[10px] text-text-muted text-center">The key works in a channel whose Side Chain jack has a plug.</p>
        <LemusCredit unit="Alesis 3630" maker="Alesis" />
      </section>
    </div>
  );
};
