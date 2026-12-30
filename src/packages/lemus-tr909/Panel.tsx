/**
 * Panel.tsx - the TR-909 of the lemus project shown with its own panel: upstream's JUCE view
 * (machines/tr909/plugin/HardwareView.cpp and HardwareService.cpp), compiled to public/lemus-ui/tr909 by juce-wasm/lemus-ui.
 * The front panel with the step keys, lamps and display, REAR with the outputs and POWER, SERVICE with the boards, the trimmer and a scope. It
 * writes `instrument.lemus.params` (LemusDrumPanel). No brand marks: lemus has none. Not affiliated with Roland.
 */
import React from 'react';
import type { PackagePanelProps } from '@engine/registry/SynthDescriptor';
import type { LemusPanel } from '@components/instruments/hardware/lemus/LemusHardwareUI';
import { LemusDrumPanel } from '../lemus-shared/LemusDrumPanel';
import { TR909 } from './machine';

const PANEL: LemusPanel = { id: TR909.id, name: 'TR-909', factory: 'createLemusTr909UI', width: 1215, height: 739 };

export const Tr909Panel: React.FC<PackagePanelProps> = ({ instrumentId }) => (
  <LemusDrumPanel key={instrumentId} panel={PANEL} machine={TR909} synthType="LemusTR909" instrumentId={instrumentId} />
);
