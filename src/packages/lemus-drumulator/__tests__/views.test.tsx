/**
 * Lemus Drumulator: both views (drumViews.tsx). Inventory: thoughts/shared/research/lemus-drumulator-parameter-audit-2026-12-30.md
 */
import { checkDrumViews } from '../../lemus-shared/__tests__/drumViews';
import { DrumulatorControls } from '../Controls';
import { DRUMULATOR } from '../machine';

checkDrumViews({
  machine: DRUMULATOR, name: 'Drumulator', synthType: 'LemusDrumulator', factory: 'createLemusDrumulatorUI', width: 931, Controls: DrumulatorControls,
  behind: ['rear', 'service'], knobs: ['mix', 'metronome'], key: ['key_2', 'D2'], toggle: 'power',
  light: (m) => m._lemus_ui_set_lamps(1), romNote: 'silent until you load',
});
