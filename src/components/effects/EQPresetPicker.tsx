/**
 * EQPresetPicker — preset dropdown for an EQ effect editor. Picking a preset
 * writes every band of that EQ (see constants/eqPresets).
 */

import React, { useState } from 'react';
import { CustomSelect } from '@components/common/CustomSelect';
import { EQ_PRESETS, eqPresetBands } from '@constants/eqPresets';

export interface EQPresetPickerProps {
  effectType: string;
  onUpdateParameter: (key: string, value: number) => void;
}

export const EQPresetPicker: React.FC<EQPresetPickerProps> = ({ effectType, onUpdateParameter }) => {
  const [picked, setPicked] = useState('');
  return (
    <div className="flex items-center gap-2 mb-3">
      <span className="text-[10px] font-mono text-text-muted">Preset</span>
      <CustomSelect
        value={picked}
        placeholder="Choose preset"
        options={EQ_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
        onChange={(id) => {
          setPicked(id);
          for (const b of eqPresetBands(effectType, id)) onUpdateParameter(b.param, b.value);
        }}
      />
    </div>
  );
};
