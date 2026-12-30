/**
 * Controls.tsx - the knob editor of the Drumulator: the shared lemus editor on the machine's table. The drawn panel (Panel.tsx)
 * is the other view of the same config.
 *
 * Reference: thoughts/shared/research/lemus-drumulator-parameter-audit-2026-12-30.md
 */
import React from 'react';
import type { PackageControlsProps } from '@engine/registry/SynthDescriptor';
import { LemusEditor } from '../lemus-shared/LemusEditor';
import { DRUMULATOR, DRUMULATOR_LAMPS } from './machine';

const noPlots = () => ({});

export const DrumulatorControls: React.FC<PackageControlsProps> = (props) => (
  <LemusEditor {...props} machine={DRUMULATOR} synthType="LemusDrumulator" label="Drumulator" maker="E-mu" lamps={DRUMULATOR_LAMPS} plots={noPlots} />
);
