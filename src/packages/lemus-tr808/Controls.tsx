/**
 * Controls.tsx - the knob editor of the TR-808: the shared lemus editor on the machine's table. The drawn panel (Panel.tsx)
 * is the other view of the same config.
 *
 * Reference: thoughts/shared/research/lemus-tr808-parameter-audit-2026-12-29.md
 */
import React from 'react';
import type { PackageControlsProps } from '@engine/registry/SynthDescriptor';
import { LemusEditor } from '../lemus-shared/LemusEditor';
import { TR808, TR808_LAMPS } from './machine';

const noPlots = () => ({});

export const Tr808Controls: React.FC<PackageControlsProps> = (props) => (
  <LemusEditor {...props} machine={TR808} synthType="LemusTR808" label="TR-808" maker="Roland" lamps={TR808_LAMPS} plots={noPlots} />
);
