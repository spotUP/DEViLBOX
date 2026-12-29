import React from 'react';
import { Toggle } from '@components/controls/Toggle';
import { useSettingsStore } from '@stores/useSettingsStore';

/**
 * The Quantize switch of the master FX: with it on, a click on a channel
 * button takes effect at the next beat of the playing song.
 */
export const MasterFxQuantizeSwitch: React.FC<{ row?: boolean }> = ({ row = false }) => {
  const quantize = useSettingsStore((s) => s.masterFxQuantize);
  const setQuantize = useSettingsStore((s) => s.setMasterFxQuantize);
  // Phone sheet: a full-width row, the name and what it does in words (a finger has no tooltip), the switch at the right.
  if (row) {
    return (
      <div className="flex w-full items-center gap-3 min-h-[44px]">
        <span className="flex-1 min-w-0">
          <span className="block text-[13px] text-text-primary">Quantize</span>
          <span className="block text-[11px] text-text-muted">A channel button takes effect at the next beat of the playing song.</span>
        </span>
        <Toggle label="Quantize" hideLabel size="sm" value={quantize} onChange={setQuantize} title={quantize
          ? 'Quantize on: a channel button takes effect at the next beat of the playing song'
          : 'Quantize off: a channel button takes effect at once'} />
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <Toggle
        label="Quantize"
        size="sm"
        value={quantize}
        onChange={setQuantize}
        title={quantize
          ? 'Quantize on: a channel button takes effect at the next beat of the playing song'
          : 'Quantize off: a channel button takes effect at once'}
      />
    </div>
  );
};
