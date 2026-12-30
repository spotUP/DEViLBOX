/**
 * Controls.tsx - the knob editor of the TR-707: the shared lemus editor on the machine's table. The drawn panel (Panel.tsx)
 * is the other view of the same config.
 *
 * Reference: thoughts/shared/research/lemus-tr707-parameter-audit-2026-12-30.md
 */
import React from 'react';
import type { PackageControlsProps } from '@engine/registry/SynthDescriptor';
import { LemusEditor } from '../lemus-shared/LemusEditor';
import { TR707, TR707_LAMPS } from './machine';

const noPlots = () => ({});

export const Tr707Controls: React.FC<PackageControlsProps> = (props) => (
  <LemusEditor {...props} machine={TR707} synthType="LemusTR707" label="TR-707" maker="Roland" lamps={TR707_LAMPS} plots={noPlots} />
);
