import React from 'react';
import { Toggle } from '@components/controls/Toggle';

export interface HardwareUIToggleProps {
  uiMode: 'simple' | 'hardware';
  setUIMode: (mode: 'simple' | 'hardware') => void;
}

/** The one Hardware UI switch for synth editor headers. The label never changes: on is the drawn panel, off the knobs. */
export const HardwareUIToggle: React.FC<HardwareUIToggleProps> = ({ uiMode, setUIMode }) => {
  const hardware = uiMode === 'hardware';
  return (
    <span className="flex items-center gap-1.5 text-[11px] text-text-secondary">
      <Toggle
        label="Hardware UI"
        hideLabel
        size="sm"
        value={hardware}
        onChange={(on) => setUIMode(on ? 'hardware' : 'simple')}
        title={hardware ? 'Switch to Simple Controls' : 'Switch to Hardware UI'}
      />
      Hardware UI
    </span>
  );
};
