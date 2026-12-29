/**
 * ProOnePanel.tsx - the Pro-One of the lemus project shown with its own panel: upstream's JUCE view
 * (machines/proone/plugin/HardwareView.cpp), compiled to public/lemus-ui/proone by juce-wasm/lemus-ui. The top of the
 * unit with its 26 knobs, two OCTAVE switches, 26 slide switches, the GATE lamp, both wheels and the 37 keys; REAR in the
 * bar below shows the back with POWER. It writes `instrument.lemus.params` (LemusSynthPanel).
 */
import React from 'react';
import { LEMUS_MACHINES } from '@engine/lemus/lemusMachines';
import { LemusSynthPanel, type LemusPanel } from './LemusHardwareUI';

const PROONE: LemusPanel = { id: LEMUS_MACHINES.LemusProOne.id, name: 'Pro-One', factory: 'createLemusProOneUI', width: 1110, height: 749 };

export const ProOneHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => (
  <LemusSynthPanel key={instrumentId} panel={PROONE} machine={LEMUS_MACHINES.LemusProOne} instrumentId={instrumentId} />
);
