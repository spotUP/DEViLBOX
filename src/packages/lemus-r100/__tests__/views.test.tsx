/**
 * Lemus R-100: both views (drumViews.tsx). Inventory: thoughts/shared/research/lemus-r100-parameter-audit-2026-12-30.md
 */
import { checkDrumViews } from '../../lemus-shared/__tests__/drumViews';
import { R100Controls } from '../Controls';
import { R100 } from '../machine';

checkDrumViews({
  machine: R100, name: 'R-100', synthType: 'LemusR100', factory: 'createLemusR100UI', width: 930, Controls: R100Controls,
  behind: ['rear', 'service'], knobs: ['metronome', 'volume'], key: ['pad_bd', 'C2'], toggle: 'power',
  light: (m) => { for (let i = 1; i <= 4; i++) m._lemus_ui_set_level(i, 1); m._lemus_ui_set_lamps(1 << 23); }, romNote: 'silent until you load',
  // The board fits a kit only when its ROM is there
  ready: (m) => { m._lemus_ui_set_level(5, 1); m._lemus_ui_set_level(6, 1); },
});
