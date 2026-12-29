/**
 * Controls.tsx - the knob editor of the Pro-One: the shared lemus editor with the plots of curves.ts (both oscillators,
 * filter, both envelopes, LFO). The drawn panel (Panel.tsx) is the other view of the same config.
 *
 * Reference: thoughts/shared/research/lemus-proone-parameter-audit-2026-12-28.md
 */
import React from 'react';
import type { PackageControlsProps } from '@engine/registry/SynthDescriptor';
import { LemusEditor } from '../lemus-shared/LemusEditor';
import { proOnePlots } from './curves';
import { PRO_ONE } from './machine';

/** MASTER TUNE reads from its centre, as the dial of the unit is printed */
const DIAL_OFFSET = { tune: 5 };

export const ProOneControls: React.FC<PackageControlsProps> = (props) => (
  <LemusEditor
    {...props} machine={PRO_ONE} synthType="LemusProOne" label="Pro-One" maker="Sequential"
    lamps={['Gate']} plots={proOnePlots} dialOffset={DIAL_OFFSET}
  />
);
