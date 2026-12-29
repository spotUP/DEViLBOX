import React from 'react';
import { Toggle } from '@components/controls/Toggle';
import { useAutoFxStore } from '@stores/useAutoFxStore';

/**
 * The Auto switch of the master and channel effects: on, the chains follow
 * the loaded song; off, the chains from before come back.
 */
export const AutoFxToggle: React.FC<{ row?: boolean }> = ({ row = false }) => {
  const enabled = useAutoFxStore((s) => s.enabled);
  const setEnabled = useAutoFxStore((s) => s.setEnabled);
  // Phone sheet: a full-width row, the name and what it does in words (a finger has no tooltip), the switch at the right.
  if (row) {
    return (
      <div className="flex w-full items-center gap-3 min-h-[44px]">
        <span className="flex-1 min-w-0">
          <span className="block text-[13px] text-text-primary">Auto</span>
          <span className="block text-[11px] text-text-muted">The loaded song chooses master and channel effects. Your own chains come back when you turn it off.</span>
        </span>
        <Toggle label="Auto" hideLabel size="sm" value={enabled} onChange={setEnabled} title={enabled
          ? 'Auto on: the master gets a light EQ and limiter for the format; each channel gets effects for its role (bass, drums, lead, pad), unknown channels stay dry. Turn off to get your own chains back'
          : 'Auto off: turn on to let the loaded song choose master and channel effects. Your current chains are kept and come back when you turn it off'} />
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <Toggle
        label="Auto"
        size="sm"
        value={enabled}
        onChange={setEnabled}
        title={enabled
          ? 'Auto on: the master gets a light EQ and limiter for the format; each channel gets effects for its role (bass, drums, lead, pad), unknown channels stay dry. Turn off to get your own chains back'
          : 'Auto off: turn on to let the loaded song choose master and channel effects. Your current chains are kept and come back when you turn it off'}
      />
    </div>
  );
};
