/**
 * Panel.tsx - the HR-16 and the HR-16:B of the lemus project shown with their own panel: upstream's JUCE view
 * (machines/hr16/plugin/HardwareView.cpp), compiled to public/lemus-ui/hr16 by juce-wasm/lemus-ui. The top with the display, the
 * keys, the pads and both sliders, and REAR with the jacks and POWER. It writes `instrument.lemus.params` (LemusDrumPanel).
 * No brand marks: lemus has none. Not affiliated with Alesis.
 */
import React from 'react';
import type { PackagePanelProps } from '@engine/registry/SynthDescriptor';
import type { LemusPanel } from '@components/instruments/hardware/lemus/LemusHardwareUI';
import { LemusDrumPanel } from '../lemus-shared/LemusDrumPanel';
import { HR16, HR16B } from './machine';

const PANEL: LemusPanel = { id: 'hr16', name: 'HR-16', factory: 'createLemusHr16UI', width: 686, height: 872 };
const PANEL_B: LemusPanel = { ...PANEL, name: 'HR-16:B' };

export const Hr16Panel: React.FC<PackagePanelProps> = ({ instrumentId }) => (
  <LemusDrumPanel key={instrumentId} panel={PANEL} machine={HR16} model={0} synthType="LemusHR16" instrumentId={instrumentId} />
);
export const Hr16bPanel: React.FC<PackagePanelProps> = ({ instrumentId }) => (
  <LemusDrumPanel key={instrumentId} panel={PANEL_B} machine={HR16B} model={1} synthType="LemusHR16B" instrumentId={instrumentId} />
);
