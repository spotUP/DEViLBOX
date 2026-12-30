/**
 * Panel.tsx - the TR-606 of the lemus project shown with its own panel: upstream's JUCE view
 * (machines/tr606/plugin/HardwareView.cpp and HardwareService.cpp), compiled to public/lemus-ui/tr606 by juce-wasm/lemus-ui.
 * The front panel with the step keys and lamps, and SERVICE with the boards and the four trimmers. It
 * writes `instrument.lemus.params` (LemusDrumPanel). No brand marks: lemus has none. Not affiliated with Roland.
 */
import React from 'react';
import type { PackagePanelProps } from '@engine/registry/SynthDescriptor';
import type { LemusPanel } from '@components/instruments/hardware/lemus/LemusHardwareUI';
import { LemusDrumPanel } from '../lemus-shared/LemusDrumPanel';
import { TR606 } from './machine';

const PANEL: LemusPanel = { id: TR606.id, name: 'TR-606', factory: 'createLemusTr606UI', width: 1200, height: 618 };

export const Tr606Panel: React.FC<PackagePanelProps> = ({ instrumentId }) => (
  <LemusDrumPanel key={instrumentId} panel={PANEL} machine={TR606} synthType="LemusTR606" instrumentId={instrumentId} />
);
