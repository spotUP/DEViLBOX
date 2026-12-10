/**
 * FadeVolumeDialog - FT2-style volume fade: linear interpolation of volume values across the scope.
 */

import React, { useState } from 'react';
import { AmountDialog } from './AmountDialog';

interface FadeVolumeDialogProps {
  scope: 'block' | 'track' | 'pattern';
  onConfirm: (startVol: number, endVol: number) => void;
  onCancel: () => void;
}

export const FadeVolumeDialog: React.FC<FadeVolumeDialogProps> = ({ scope, onConfirm, onCancel }) => {
  const [startVol, setStartVol] = useState(64);
  const [endVol, setEndVol] = useState(0);
  return (
    <AmountDialog
      title="Fade Volume"
      scope={scope}
      fields={[
        { label: 'Start Volume', value: startVol, min: 0, max: 64, onChange: setStartVol },
        { label: 'End Volume', value: endVol, min: 0, max: 64, onChange: setEndVol },
      ]}
      hint="Volume moves in a straight line from start to end across every row."
      onConfirm={() => onConfirm(Math.round(startVol), Math.round(endVol))}
      onCancel={onCancel}
    />
  );
};
