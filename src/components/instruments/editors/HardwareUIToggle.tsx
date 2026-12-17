import React from 'react';
import { Cpu, Monitor } from 'lucide-react';
import { Button } from '../../ui/Button';

export interface HardwareUIToggleProps {
  uiMode: 'simple' | 'hardware';
  setUIMode: (mode: 'simple' | 'hardware') => void;
}

/** The one "Switch to Hardware UI" / "Switch to Simple Controls" toggle for synth editor headers. */
export const HardwareUIToggle: React.FC<HardwareUIToggleProps> = ({ uiMode, setUIMode }) => {
  const hardware = uiMode === 'hardware';
  return (
    <Button
      variant="default"
      size="sm"
      data-ui="button"
      aria-pressed={hardware}
      onClick={() => setUIMode(hardware ? 'simple' : 'hardware')}
      className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 font-normal ${
        hardware
          ? 'bg-accent-primary/20 text-accent-primary ring-1 ring-accent-primary/50'
          : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
      }`}
      title={hardware ? 'Switch to Simple Controls' : 'Switch to Hardware UI'}
    >
      {hardware ? <Cpu size={14} /> : <Monitor size={14} />}
      <span className="text-[11px]">{hardware ? 'Hardware UI' : 'Simple UI'}</span>
    </Button>
  );
};
