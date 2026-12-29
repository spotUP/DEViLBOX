/** The editors of the lemus machines that are not packages yet, in the shape a package's editor has. */
import { lazy, type ComponentType } from 'react';
import type { PackageControlsProps } from '@engine/registry/SynthDescriptor';
import type { LemusSynthType } from '@engine/lemus/lemusMachines';

export const LEMUS_EDITORS: Record<LemusSynthType, ComponentType<PackageControlsProps>> = {
  LemusMs20: lazy(() => import('./LemusControls').then((m) => ({ default: m.Ms20Controls }))),
  LemusSH101: lazy(() => import('./LemusMachineControls').then((m) => ({ default: m.Sh101Controls }))),
  LemusTB303: lazy(() => import('./LemusMachineControls').then((m) => ({ default: m.Tb303Controls }))),
};
