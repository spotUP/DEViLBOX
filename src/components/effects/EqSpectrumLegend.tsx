/** Row under an equaliser curve: what the two spectrum shapes are, and their switch. */
import React from 'react';
import { Toggle } from '@components/controls/Toggle';
import { useSettingsStore } from '@stores/useSettingsStore';

export const EqSpectrumLegend: React.FC = () => {
  const on = useSettingsStore((s) => s.eqSpectrum);
  const setOn = useSettingsStore((s) => s.setEqSpectrum);
  return (
    <div className="min-h-6 pt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-text-secondary">
      {on && (
        <>
          <span className="flex items-center gap-1"><span className="w-3 h-px bg-text-secondary" />Before the equaliser</span>
          <span className="flex items-center gap-1"><span className="w-3 h-2 rounded-sm bg-text-muted opacity-40" />After the equaliser</span>
        </>
      )}
      <span className="ml-auto flex items-center gap-2">
        Spectrum
        <Toggle label="Spectrum" hideLabel size="sm" value={on} onChange={setOn} />
      </span>
    </div>
  );
};
