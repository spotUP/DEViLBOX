/**
 * Panel.tsx - the Minimoog Model D of the lemus project shown with its own panel: upstream's JUCE view
 * (machines/minimoog/plugin/HardwareView.cpp), compiled to public/lemus-ui/minimoog by juce-wasm/lemus-ui. The front panel
 * with its knobs, rotary switches, rockers and lamps, the left-hand controller with both wheels and the 44 keys; the PHONES
 * jack takes the feedback cable, REAR in the bar below shows its other end. It writes `instrument.lemus.params`
 * (LemusSynthPanel). No brand marks: lemus has none. Not affiliated with Moog Music.
 */
import React from 'react';
import type { PackagePanelProps } from '@engine/registry/SynthDescriptor';
import { LemusSynthPanel, type LemusPanel } from '@components/instruments/hardware/lemus/LemusHardwareUI';
import { MINIMOOG } from './machine';

const PANEL: LemusPanel = { id: MINIMOOG.id, name: 'Minimoog Model D', factory: 'createLemusMinimoogUI', width: 1294, height: 811 };

export const MinimoogPanel: React.FC<PackagePanelProps> = ({ instrumentId }) => (
  <LemusSynthPanel key={instrumentId} panel={PANEL} machine={MINIMOOG} instrumentId={instrumentId} />
);
