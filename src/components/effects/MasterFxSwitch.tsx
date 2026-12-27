/**
 * The Master FX quick switch: one remembered state (useAudioStore
 * masterEffectsBypassed), shown in the tracker toolbar and in the DJ top bar
 * (owner, 2026-12-27: "Same switch, shown in DJ").
 */
import React from 'react';
import { Toggle } from '@components/controls/Toggle';
import { useAudioStore, selectMasterFxSwitchOn } from '@stores/useAudioStore';

export interface MasterFxSwitchProps {
  /** Turned on with an empty chain: nothing to hear yet, so the host opens its place to add an effect. */
  onEmptyChain: () => void;
}

export const MasterFxSwitch: React.FC<MasterFxSwitchProps> = ({ onEmptyChain }) => {
  const bypassed = useAudioStore((s) => s.masterEffectsBypassed);
  const on = useAudioStore(selectMasterFxSwitchOn);
  return (
    <Toggle
      label="Master effects"
      hideLabel
      size="sm"
      value={on}
      onChange={(next) => {
        useAudioStore.getState().setMasterEffectsBypassed(!next);
        if (next && useAudioStore.getState().masterEffects.length === 0) onEmptyChain();
      }}
      title={bypassed ? 'Master effects bypassed, click to turn them back on' : on ? 'Master effects on, click to bypass' : 'No master effects, click to add one'}
    />
  );
};
