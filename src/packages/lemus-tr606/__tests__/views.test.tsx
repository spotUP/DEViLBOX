/**
 * Lemus TR-606: both views (drumViews.tsx). Inventory: thoughts/shared/research/lemus-tr606-parameter-audit-2026-12-30.md
 */
import { checkDrumViews } from '../../lemus-shared/__tests__/drumViews';
import { Tr606Controls } from '../Controls';
import { TR606 } from '../machine';

checkDrumViews({
  machine: TR606, name: 'TR-606', synthType: 'LemusTR606', factory: 'createLemusTr606UI', width: 1200, Controls: Tr606Controls,
  behind: ['service'], knobs: ['bd_level', 'sd_level'], key: ['key_2', 'C2'], toggle: 'sync',
  light: (m) => m._lemus_ui_set_lamps(1), romNote: 'play without a ROM',
});
