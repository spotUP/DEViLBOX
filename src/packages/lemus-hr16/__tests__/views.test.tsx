/**
 * Lemus HR-16 and HR-16:B: both views (drumViews.tsx). Inventory: thoughts/shared/research/lemus-hr16-parameter-audit-2026-12-30.md
 */
import { describe } from 'vitest';
import { checkDrumViews, type DrumViews } from '../../lemus-shared/__tests__/drumViews';
import { Hr16Controls, Hr16bControls } from '../Controls';
import { HR16, HR16B } from '../machine';

const both: Omit<DrumViews, 'machine' | 'name' | 'synthType' | 'Controls'> = {
  factory: 'createLemusHr16UI', width: 686, behind: ['rear'], knobs: ['volume', 'slider'], key: ['pad_kick', 'C2'], toggle: 'power',
  light: (m) => { for (let i = 1; i <= 4; i++) m._lemus_ui_set_level(i, 1); m._lemus_ui_set_lamps(1 << 1); }, romNote: 'silent until you load',
};
describe('HR-16', () => checkDrumViews({ ...both, machine: HR16, name: 'HR-16', synthType: 'LemusHR16', Controls: Hr16Controls }));
describe('HR-16:B', () => checkDrumViews({ ...both, machine: HR16B, name: 'HR-16:B', synthType: 'LemusHR16B', Controls: Hr16bControls }));
