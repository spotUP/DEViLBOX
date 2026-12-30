/**
 * Controls.tsx - the knob editor of the HR-16 and the HR-16:B: the shared lemus editor on the machine's table. The drawn panel
 * (Panel.tsx) is the other view of the same config.
 *
 * Reference: thoughts/shared/research/lemus-hr16-parameter-audit-2026-12-30.md
 */
import React from 'react';
import type { PackageControlsProps } from '@engine/registry/SynthDescriptor';
import { LemusEditor } from '../lemus-shared/LemusEditor';
import { HR16, HR16B, HR16_LAMPS } from './machine';

const noPlots = () => ({});

export const Hr16Controls: React.FC<PackageControlsProps> = (props) => (
  <LemusEditor {...props} machine={HR16} synthType="LemusHR16" label="HR-16" maker="Alesis" lamps={HR16_LAMPS} plots={noPlots} />
);
export const Hr16bControls: React.FC<PackageControlsProps> = (props) => (
  <LemusEditor {...props} machine={HR16B} synthType="LemusHR16B" label="HR-16:B" maker="Alesis" lamps={HR16_LAMPS} plots={noPlots} />
);
