/**
 * LemusRatEditor.tsx - the editor of the ProCo RAT of the lemus project: the drawn pedal, or every parameter as a design-system
 * control. Both write the same stored parameters; names and ranges come from RAT_PARAMS.
 *
 * Reference: thoughts/shared/research/lemus-rat-parameter-audit-2026-12-28.md
 */
import React from 'react';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { RAT_ON, RAT_PARAMS, type RatParamKey } from '@engine/lemus/lemusEffects';
import { LemusRatFaceplate, ratText } from '../hardware/LemusRatFaceplate';
import { LemusCredit } from './LemusCredit';
import { LemusScope } from './LemusScope';
import { SectionHeader, type VisualEffectEditorProps } from './shared';
import { MODULE_COLOR, useModule } from './useModule';

export const LemusRatEditor: React.FC<VisualEffectEditorProps> = (props) => {
  const m = useModule<RatParamKey>(props, 'lemusRat', RAT_PARAMS, []);
  const on = m.get('on') > 0.5;
  return (
    <div className="flex flex-col items-center space-y-4 w-full">
      <LemusScope effectId={props.effect.id} />
      <section className="flex flex-col gap-3 rounded-xl p-4 border border-dark-border bg-dark-bgSecondary shadow-inner-dark w-full min-w-0">
        <SectionHeader size="lg" color={MODULE_COLOR} title="ProCo RAT 1984" />
        {m.plate ? <LemusRatFaceplate get={m.get} set={m.set} /> : (
          <div className="flex flex-wrap items-center justify-center gap-6">
            {(['distortion', 'filter', 'volume', 'input'] as const).map((key) => m.knob(key, ratText[key]))}
            <Toggle label="On" value={on} onChange={(v) => m.set('on', v ? 1 : 0)} color={MODULE_COLOR} title={`Footswitch: ${RAT_ON[on ? 1 : 0]}`} />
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
