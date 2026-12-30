/**
 * Controls.tsx - the knob editor of the TR-909: the shared lemus editor on the machine's table. The drawn panel (Panel.tsx)
 * is the other view of the same config.
 *
 * Reference: thoughts/shared/research/lemus-tr909-parameter-audit-2026-12-29.md
 */
import React from 'react';
import type { PackageControlsProps } from '@engine/registry/SynthDescriptor';
import { LemusEditor } from '../lemus-shared/LemusEditor';
import { TR909, TR909_LAMPS } from './machine';

const noPlots = () => ({});

export const Tr909Controls: React.FC<PackageControlsProps> = (props) => (
  <LemusEditor {...props} machine={TR909} synthType="LemusTR909" label="TR-909" maker="Roland" lamps={TR909_LAMPS} plots={noPlots} />
);
