/**
 * Lemus RY30: both views (drumViews.tsx). Inventory: thoughts/shared/research/lemus-ry30-parameter-audit-2026-12-30.md
 */
import { checkDrumViews } from '../../lemus-shared/__tests__/drumViews';
import { Ry30Controls } from '../Controls';
import { RY30 } from '../machine';

checkDrumViews({
  machine: RY30, name: 'RY30', synthType: 'LemusRY30', factory: 'createLemusRy30UI', width: 1221, Controls: Ry30Controls,
  behind: ['rear'], knobs: ['volume', 'data'], key: ['pad_g', 'C2'], toggle: 'power',
  light: (m) => { for (let i = 1; i <= 4; i++) m._lemus_ui_set_level(i, 1); m._lemus_ui_set_lamps(2); }, romNote: 'silent until you load',
});
