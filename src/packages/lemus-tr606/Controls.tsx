/**
 * Controls.tsx - the knob editor of the TR-606: the shared lemus editor on the machine's table. The drawn panel (Panel.tsx)
 * is the other view of the same config.
 *
 * Reference: thoughts/shared/research/lemus-tr606-parameter-audit-2026-12-30.md
 */
import React from 'react';
import type { PackageControlsProps } from '@engine/registry/SynthDescriptor';
import { LemusEditor } from '../lemus-shared/LemusEditor';
import { TR606, TR606_LAMPS } from './machine';

const noPlots = () => ({});

export const Tr606Controls: React.FC<PackageControlsProps> = (props) => (
  <LemusEditor {...props} machine={TR606} synthType="LemusTR606" label="TR-606" maker="Roland" lamps={TR606_LAMPS} plots={noPlots} />
);
