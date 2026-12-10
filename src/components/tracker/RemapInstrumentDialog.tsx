/**
 * RemapInstrumentDialog - FT2-style instrument remap: replaces one instrument number with another in the scope.
 */

import React, { useState } from 'react';
import { AmountDialog } from './AmountDialog';

interface RemapInstrumentDialogProps {
  scope: 'block' | 'track' | 'pattern' | 'song';
  onConfirm: (source: number, dest: number) => void;
  onCancel: () => void;
}

export const RemapInstrumentDialog: React.FC<RemapInstrumentDialogProps> = ({ scope, onConfirm, onCancel }) => {
  const [source, setSource] = useState(1);
  const [dest, setDest] = useState(1);
  return (
    <AmountDialog
      title="Remap Instrument"
      scope={scope}
      fields={[
        { label: 'Source Instrument', value: source, min: 0, max: 255, onChange: setSource },
        { label: 'Destination Instrument', value: dest, min: 0, max: 255, onChange: setDest },
      ]}
      warning={source === dest ? 'Source and destination are the same, so nothing changes.' : undefined}
      onConfirm={() => onConfirm(Math.round(source), Math.round(dest))}
      onCancel={onCancel}
    />
  );
};
