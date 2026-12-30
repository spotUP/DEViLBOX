/**
 * Panel.tsx - the TR-707 of the lemus project shown with its own panel: upstream's JUCE view
 * (machines/tr707/plugin/HardwareView.cpp and HardwareService.cpp), compiled to public/lemus-ui/tr707 by juce-wasm/lemus-ui.
 * The front panel with the keys, lamps and the display, REAR with the outputs, SERVICE with the voicing board and the trimmers. It
 * writes `instrument.lemus.params` (LemusDrumPanel). No brand marks: lemus has none. Not affiliated with Roland.
 */
import React from 'react';
import type { PackagePanelProps } from '@engine/registry/SynthDescriptor';
import type { LemusPanel } from '@components/instruments/hardware/lemus/LemusHardwareUI';
import { LemusDrumPanel } from '../lemus-shared/LemusDrumPanel';
import { TR707 } from './machine';

const PANEL: LemusPanel = { id: TR707.id, name: 'TR-707', factory: 'createLemusTr707UI', width: 1216, height: 840 };

export const Tr707Panel: React.FC<PackagePanelProps> = ({ instrumentId }) => (
  <LemusDrumPanel key={instrumentId} panel={PANEL} machine={TR707} synthType="LemusTR707" instrumentId={instrumentId} />
);
