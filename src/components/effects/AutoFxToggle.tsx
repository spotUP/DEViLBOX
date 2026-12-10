import React from 'react';
import { Toggle } from '@components/controls/Toggle';
import { useAutoFxStore } from '@stores/useAutoFxStore';

/**
 * The Auto switch of the master and channel effects: on, the chains follow
 * the loaded song; off, the chains from before come back.
 */
export const AutoFxToggle: React.FC = () => {
  const enabled = useAutoFxStore((s) => s.enabled);
  const setEnabled = useAutoFxStore((s) => s.setEnabled);
  return (
    <div className="flex items-center gap-2">
      <Toggle
        label="Auto"
        size="sm"
        value={enabled}
        onChange={setEnabled}
        title={enabled
          ? 'Auto on: master and channel effects are chosen from the loaded song (format, tempo, channel roles). Turn off to get your own chains back'
          : 'Auto off: turn on to let the loaded song choose master and channel effects. Your current chains are kept and come back when you turn it off'}
      />
    </div>
  );
};
