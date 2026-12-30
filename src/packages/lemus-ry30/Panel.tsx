/**
 * Panel.tsx - the RY30 of the lemus project shown with its own panel: upstream's JUCE view (machines/ry30/plugin/HardwareView.cpp),
 * compiled to public/lemus-ui/ry30 by juce-wasm/lemus-ui. The top with the display, the keys, the pads, the sliders and the wheel,
 * and REAR with the jacks, POWER and a foot switch. It writes `instrument.lemus.params` (LemusDrumPanel). No brand marks: lemus
 * has none. Not affiliated with Yamaha.
 */
import React from 'react';
import type { PackagePanelProps } from '@engine/registry/SynthDescriptor';
import type { LemusPanel } from '@components/instruments/hardware/lemus/LemusHardwareUI';
import { LemusDrumPanel } from '../lemus-shared/LemusDrumPanel';
import { RY30 } from './machine';

const PANEL: LemusPanel = { id: RY30.id, name: 'RY30', factory: 'createLemusRy30UI', width: 1221, height: 872 };

export const Ry30Panel: React.FC<PackagePanelProps> = ({ instrumentId }) => (
  <LemusDrumPanel key={instrumentId} panel={PANEL} machine={RY30} synthType="LemusRY30" instrumentId={instrumentId} />
);
