/**
 * Panel.tsx - the TR-808 of the lemus project shown with its own panel: upstream's JUCE view
 * (machines/tr808/plugin/HardwareView.cpp and HardwareService.cpp), compiled to public/lemus-ui/tr808 by juce-wasm/lemus-ui.
 * The front panel with the step keys and lamps, REAR with the outputs, SERVICE with the boards, the trimmers and a scope. It
 * writes `instrument.lemus.params` (LemusDrumPanel). No brand marks: lemus has none. Not affiliated with Roland.
 */
import React from 'react';
import type { PackagePanelProps } from '@engine/registry/SynthDescriptor';
import type { LemusPanel } from '@components/instruments/hardware/lemus/LemusHardwareUI';
import { LemusDrumPanel } from '../lemus-shared/LemusDrumPanel';
import { TR808 } from './machine';

const PANEL: LemusPanel = { id: TR808.id, name: 'TR-808', factory: 'createLemusTr808UI', width: 1220, height: 772 };

export const Tr808Panel: React.FC<PackagePanelProps> = ({ instrumentId }) => (
  <LemusDrumPanel key={instrumentId} panel={PANEL} machine={TR808} synthType="LemusTR808" instrumentId={instrumentId} />
);
