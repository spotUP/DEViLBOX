/**
 * Lemus SP-12: both views (drumViews.tsx). Inventory: thoughts/shared/research/lemus-sp12-parameter-audit-2026-12-30.md
 */
import { checkDrumViews } from '../../lemus-shared/__tests__/drumViews';
import { Sp12Controls } from '../Controls';
import { SP12 } from '../machine';

checkDrumViews({
  machine: SP12, name: 'SP-12', synthType: 'LemusSP12', factory: 'createLemusSp12UI', width: 1004, Controls: Sp12Controls,
  behind: ['rear'], knobs: ['mix', 'metronome'], key: ['key_play_1', 'C2'], toggle: 'power',
  light: (m) => m._lemus_ui_set_lamps(1 << 9), romNote: 'silent until you load',
});
