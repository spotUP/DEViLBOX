/**
 * Lemus TR-707: both views (drumViews.tsx). Inventory: thoughts/shared/research/lemus-tr707-parameter-audit-2026-12-30.md
 */
import { checkDrumViews } from '../../lemus-shared/__tests__/drumViews';
import { Tr707Controls } from '../Controls';
import { TR707 } from '../machine';

checkDrumViews({
  machine: TR707, name: 'TR-707', synthType: 'LemusTR707', factory: 'createLemusTr707UI', width: 1216, Controls: Tr707Controls,
  behind: ['rear', 'service'], knobs: ['bd_level', 'sd_level'], key: ['key_2', 'C2'], toggle: 'power',
  light: (m) => m._lemus_ui_set_lamps(1), romNote: 'silent until you load',
});
