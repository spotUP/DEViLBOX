/**
 * Controls.tsx - the knob editor of the RY30: the shared lemus editor on the machine's table. The drawn panel (Panel.tsx)
 * is the other view of the same config.
 *
 * Reference: thoughts/shared/research/lemus-ry30-parameter-audit-2026-12-30.md
 */
import React from 'react';
import type { PackageControlsProps } from '@engine/registry/SynthDescriptor';
import { LemusEditor } from '../lemus-shared/LemusEditor';
import { RY30, RY30_LAMPS } from './machine';

const noPlots = () => ({});

export const Ry30Controls: React.FC<PackageControlsProps> = (props) => (
  <LemusEditor {...props} machine={RY30} synthType="LemusRY30" label="RY30" maker="Yamaha" lamps={RY30_LAMPS} plots={noPlots} />
);
