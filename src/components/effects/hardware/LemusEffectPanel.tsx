/**
 * LemusEffectPanel.tsx - the lemus effects shown with their own panels (juce-wasm/lemus-ui), one component each. The panel
 * writes through `set` of the editor, as the knobs do. The unit's own power or bypass switch (`fixed`) stays on: the effect
 * list has the switch.
 */
import React, { useContext, useMemo } from 'react';
import type { EffectConfig } from '@typedefs/instrument';
import { LemusHardwareUI, type LemusPanel, type LemusPanelSource } from '@components/instruments/hardware/lemus/LemusHardwareUI';
import { LEMUS_EFFECTS, type LemusEffectType, type LemusMachineParam } from '@engine/lemus/lemusEffects';
import { getParam } from '../editors/shared';
import { useLemusEffectLamps, useLemusEffectLevels } from './useLemusEffectLamps';
import { PhoneFrontScroller } from './PhoneFrontScroller';
import { EffectPageBareContext } from '../effectPageChrome';

/** A 19 inch strip: on the phone's effect page at a readable height, moved sideways (PhoneFrontScroller); elsewhere as it is. */
const Front: React.FC<{ panel: LemusPanel; children: React.ReactNode }> = ({ panel, children }) => {
  const phone = useContext(EffectPageBareContext);
  return phone ? <PhoneFrontScroller name={panel.name} aspect={panel.width / panel.height}>{children}</PhoneFrontScroller> : <>{children}</>;
};

type Set<K extends string> = (key: K, value: number) => void;
interface Props<K extends string> { effect: EffectConfig; set: Set<K> }

function useSource<K extends string>(type: LemusEffectType, { effect, set }: Props<K>): Pick<LemusPanelSource, 'values' | 'write'> {
  const machine: readonly LemusMachineParam[] = LEMUS_EFFECTS[type].machine;
  const stored = JSON.stringify(machine.map((p) => (p.fixed ? p.def : getParam(effect, p.key, p.def))));
  const values = useMemo(() => JSON.parse(stored) as number[], [stored]);
  return { values, write: (index, value) => { if (!machine[index].fixed) set(machine[index].key as K, value); } };
}

const BBE362: LemusPanel = { id: LEMUS_EFFECTS.LemusBbe362.id, name: 'BBE 362', factory: 'createLemusBbe362UI', width: 1255, height: 154 };
export function Bbe362Panel<K extends string>(props: Props<K>): React.ReactElement {
  const copies = useLemusEffectLamps(props.effect.id);
  // Several copies running: the brightest of each lamp. The Clip lamps are four bits each.
  const clip = (shift: number) => Math.max(0, ...copies.map((bits) => (bits >> shift) & 15)) << shift;
  const lamps = clip(0) | clip(4) | copies.reduce((all, bits) => all | (bits & 0x300), 0);
  return <Front panel={BBE362}><LemusHardwareUI panel={BBE362} source={{ ...useSource('LemusBbe362', props), lamps }} /></Front>;
}

/** As tall as wide and a half: at the full width of an editor it would not fit a screen. */
const RAT: LemusPanel = { id: LEMUS_EFFECTS.LemusRat.id, name: 'ProCo RAT', factory: 'createLemusRatUI', width: 630, height: 890, maxWidth: 420 };
export function RatPanel<K extends string>(props: Props<K>): React.ReactElement {
  return <LemusHardwareUI panel={RAT} source={useSource('LemusRat', props)} />;
}

const A3630: LemusPanel = { id: LEMUS_EFFECTS.LemusA3630.id, name: 'Alesis 3630', factory: 'createLemusA3630UI', width: 1255, height: 156 };
export function A3630Panel<K extends string>(props: Props<K>): React.ReactElement {
  const levels = useLemusEffectLevels(props.effect.id);
  return <Front panel={A3630}><LemusHardwareUI panel={A3630} source={{ ...useSource('LemusA3630', props), levels }} /></Front>;
}
