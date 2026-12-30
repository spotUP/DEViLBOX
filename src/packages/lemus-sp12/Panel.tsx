/**
 * Panel.tsx - the SP-12 of the lemus project shown with its own panel: upstream's JUCE view
 * (machines/sp12/plugin/HardwareView.cpp), compiled to public/lemus-ui/sp12 by juce-wasm/lemus-ui. The front panel with the keys,
 * pads, sliders, lamps and the display, REAR with POWER, the output jacks and the foot switches. It writes
 * `instrument.lemus.params` (LemusDrumPanel). No brand marks: lemus has none. Not affiliated with E-mu.
 */
import React from 'react';
import type { PackagePanelProps } from '@engine/registry/SynthDescriptor';
import type { LemusPanel } from '@components/instruments/hardware/lemus/LemusHardwareUI';
import { LemusDrumPanel } from '../lemus-shared/LemusDrumPanel';
import { SP12 } from './machine';

const PANEL: LemusPanel = { id: SP12.id, name: 'SP-12', factory: 'createLemusSp12UI', width: 1004, height: 828 };

export const Sp12Panel: React.FC<PackagePanelProps> = ({ instrumentId }) => (
  <LemusDrumPanel key={instrumentId} panel={PANEL} machine={SP12} synthType="LemusSP12" instrumentId={instrumentId} />
);
