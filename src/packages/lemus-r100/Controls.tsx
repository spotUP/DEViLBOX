/**
 * Controls.tsx - the knob editor of the R100: the shared lemus editor on the machine's table. The drawn panel (Panel.tsx)
 * is the other view of the same config.
 *
 * Reference: thoughts/shared/research/lemus-r100-parameter-audit-2026-12-30.md
 */
import React from 'react';
import type { PackageControlsProps } from '@engine/registry/SynthDescriptor';
import { LemusEditor } from '../lemus-shared/LemusEditor';
import { R100, R100_LAMPS } from './machine';

const noPlots = () => ({});

export const R100Controls: React.FC<PackageControlsProps> = (props) => (
  <LemusEditor {...props} machine={R100} synthType="LemusR100" label="R-100" maker="Kawai" lamps={R100_LAMPS} plots={noPlots} />
);
