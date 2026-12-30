/**
 * Controls.tsx - the knob editor of the SP-12: the shared lemus editor on the machine's table. The drawn panel (Panel.tsx)
 * is the other view of the same config.
 *
 * Reference: thoughts/shared/research/lemus-sp12-parameter-audit-2026-12-30.md
 */
import React from 'react';
import type { PackageControlsProps } from '@engine/registry/SynthDescriptor';
import { LemusEditor } from '../lemus-shared/LemusEditor';
import { SP12, SP12_LAMPS } from './machine';

const noPlots = () => ({});

export const Sp12Controls: React.FC<PackageControlsProps> = (props) => (
  <LemusEditor {...props} machine={SP12} synthType="LemusSP12" label="SP-12" maker="E-mu" lamps={SP12_LAMPS} plots={noPlots} />
);
