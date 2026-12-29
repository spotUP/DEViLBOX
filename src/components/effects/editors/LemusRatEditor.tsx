/**
 * LemusRatEditor.tsx - the editor of the ProCo RAT of the lemus project: the pedal's own panel (upstream's, as wasm), or every
 * parameter as a design-system control. Both write the same stored parameters; names and ranges come from RAT_PARAMS.
 *
 * Reference: thoughts/shared/research/lemus-rat-parameter-audit-2026-12-28.md
 */
import React from 'react';
import { Knob } from '@components/controls/Knob';
import { RAT_PARAMS, lemusInputText, lemusKnobText, type RatParamKey } from '@engine/lemus/lemusEffects';
import { RatPanel } from '../hardware/LemusEffectPanel';
import { LemusCredit } from './LemusCredit';
import { LemusScope } from './LemusScope';
import { SectionHeader, type VisualEffectEditorProps } from './shared';
import { MODULE_COLOR, useModule } from './useModule';

export const LemusRatEditor: React.FC<VisualEffectEditorProps> = (props) => {
  const m = useModule<RatParamKey>(props, 'lemusRat', RAT_PARAMS, []);
  return (
    <div className="flex flex-col items-center space-y-4 w-full">
      <LemusScope effectId={props.effect.id} />
      <section className="flex flex-col gap-3 rounded-xl p-4 border border-dark-border bg-dark-bgSecondary shadow-inner-dark w-full min-w-0">
        {!m.bare && <SectionHeader size="lg" color={MODULE_COLOR} title="ProCo RAT 1984" />}
        {m.plate ? <RatPanel key={props.effect.id} effect={props.effect} set={m.set} /> : (
          <div className="flex flex-wrap items-center justify-center gap-6">
            {(['distortion', 'filter', 'volume', 'input'] as const).map((key) => m.knob(key, key === 'input' ? lemusInputText : lemusKnobText))}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-center gap-4">
          {m.viewButton}
          <Knob
            value={props.effect.wet} min={0} max={100} onChange={props.onUpdateWet} label="Mix" color={MODULE_COLOR}
            formatValue={(v) => `${Math.round(v)}%`}
          />
        </div>
        <LemusCredit unit="ProCo RAT" maker="Pro Co Sound" />
      </section>
    </div>
  );
};
