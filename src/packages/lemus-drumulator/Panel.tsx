/**
 * Panel.tsx - the Drumulator of the lemus project shown with its own panel: upstream's JUCE view
 * (machines/drumulator/plugin/HardwareView.cpp and HardwareService.cpp), compiled to public/lemus-ui/drumulator by
 * juce-wasm/lemus-ui. The front panel with the keys, pads, lamps and the two displays, REAR with POWER and the foot switches,
 * SERVICE with the main board and the toms' trimmers. It writes `instrument.lemus.params` (LemusDrumPanel). No brand marks: lemus
 * has none. Not affiliated with E-mu.
 */
import React from 'react';
import type { PackagePanelProps } from '@engine/registry/SynthDescriptor';
import type { LemusPanel } from '@components/instruments/hardware/lemus/LemusHardwareUI';
import { LemusDrumPanel } from '../lemus-shared/LemusDrumPanel';
import { DRUMULATOR } from './machine';

const PANEL: LemusPanel = { id: DRUMULATOR.id, name: 'Drumulator', factory: 'createLemusDrumulatorUI', width: 931, height: 965 };

export const DrumulatorPanel: React.FC<PackagePanelProps> = ({ instrumentId }) => (
  <LemusDrumPanel key={instrumentId} panel={PANEL} machine={DRUMULATOR} synthType="LemusDrumulator" instrumentId={instrumentId} />
);
