/**
 * Panel.tsx - the Pro-One of the lemus project shown with its own panel: upstream's JUCE view
 * (machines/proone/plugin/HardwareView.cpp), compiled to public/lemus-ui/proone by juce-wasm/lemus-ui. The top of the
 * unit with its 26 knobs, two OCTAVE switches, 26 slide switches, the GATE lamp, both wheels and the 37 keys; REAR in the
 * bar below shows the back with POWER. It writes `instrument.lemus.params` (LemusSynthPanel). No brand marks: lemus has
 * none. Not affiliated with Sequential.
 */
import React from 'react';
import type { PackagePanelProps } from '@engine/registry/SynthDescriptor';
import { LemusSynthPanel, type LemusPanel } from '@components/instruments/hardware/lemus/LemusHardwareUI';
import { PRO_ONE } from './machine';

const PANEL: LemusPanel = { id: PRO_ONE.id, name: 'Pro-One', factory: 'createLemusProOneUI', width: 1110, height: 749 };

export const ProOnePanel: React.FC<PackagePanelProps> = ({ instrumentId }) => (
  <LemusSynthPanel key={instrumentId} panel={PANEL} machine={PRO_ONE} instrumentId={instrumentId} />
);
