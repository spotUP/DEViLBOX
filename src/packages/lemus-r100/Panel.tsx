/**
 * Panel.tsx - the R-100 of the lemus project shown with its own panel: upstream's JUCE view (machines/r100/plugin/Hardware*.cpp),
 * compiled to public/lemus-ui/r100 by juce-wasm/lemus-ui. The top with the display, the keys, the pads and both knobs, REAR with
 * the jacks and POWER, and SERVICE with the main board, where the sound ROM is changed. It writes `instrument.lemus.params`
 * (LemusDrumPanel). No brand marks: lemus has none. Not affiliated with Kawai.
 */
import React from 'react';
import type { PackagePanelProps } from '@engine/registry/SynthDescriptor';
import type { LemusPanel } from '@components/instruments/hardware/lemus/LemusHardwareUI';
import { LemusDrumPanel } from '../lemus-shared/LemusDrumPanel';
import { R100 } from './machine';

// 422.8 x 288.8 mm at 2.2 pixels a millimetre, and the bar
const PANEL: LemusPanel = { id: R100.id, name: 'R-100', factory: 'createLemusR100UI', width: 930, height: 675 };

export const R100Panel: React.FC<PackagePanelProps> = ({ instrumentId }) => (
  <LemusDrumPanel key={instrumentId} panel={PANEL} machine={R100} synthType="LemusR100" instrumentId={instrumentId} />
);
