/**
 * Controls.tsx - the knob editor of the Minimoog: the shared lemus editor with the plots of curves.ts (three oscillators,
 * both contours). The drawn panel (Panel.tsx) is the other view of the same config.
 *
 * Reference: thoughts/shared/research/lemus-minimoog-parameter-audit-2026-12-29.md
 */
import React from 'react';
import type { PackageControlsProps } from '@engine/registry/SynthDescriptor';
import { LemusEditor } from '../lemus-shared/LemusEditor';
import { minimoogPlots } from './curves';
import { MINIMOOG } from './machine';

export const MinimoogControls: React.FC<PackageControlsProps> = (props) => (
  <LemusEditor {...props} machine={MINIMOOG} synthType="LemusMinimoog" label="Minimoog Model D" maker="Moog Music" lamps={['Overload']} plots={minimoogPlots} />
);
