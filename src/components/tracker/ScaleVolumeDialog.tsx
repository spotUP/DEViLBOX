/**
 * ScaleVolumeDialog - FT2-style volume scaling: multiplies every volume value in the scope by a factor.
 */

import React, { useState } from 'react';
import { AmountDialog } from './AmountDialog';

interface ScaleVolumeDialogProps {
  scope: 'block' | 'track' | 'pattern';
  onConfirm: (factor: number) => void;
  onCancel: () => void;
}

export const ScaleVolumeDialog: React.FC<ScaleVolumeDialogProps> = ({ scope, onConfirm, onCancel }) => {
  const [percent, setPercent] = useState(100);
  return (
    <AmountDialog
      title="Scale Volume"
      scope={scope}
      fields={[{ label: 'Scale Percent', value: percent, min: 0, max: 200, onChange: setPercent }]}
      hint="50 halves every volume, 100 leaves it unchanged, 200 doubles it (clamped to the maximum)."
      onConfirm={() => onConfirm(percent / 100)}
      onCancel={onCancel}
    />
  );
};
