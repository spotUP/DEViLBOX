/**
 * InstrumentEffectsModal - the effects editor opened on the current
 * instrument's chain. The editor is EffectsEditor; this only names the target.
 */

import React, { useMemo } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { EffectsEditor } from './EffectsEditor';
import type { FxChainTarget } from './fxChainTarget';

export interface InstrumentEffectsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const InstrumentEffectsModal: React.FC<InstrumentEffectsModalProps> = ({ isOpen, onClose }) => {
  const instrumentId = useInstrumentStore((s) => s.instruments.find((i) => i.id === s.currentInstrumentId)?.id);
  const target = useMemo<FxChainTarget | null>(
    () => (instrumentId === undefined ? null : { kind: 'instrument', instrumentId }),
    [instrumentId],
  );

  if (!isOpen || !target) return null;

  return <EffectsEditor isOpen={isOpen} onClose={onClose} target={target} />;
};
