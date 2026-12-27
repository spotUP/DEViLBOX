/**
 * The Aelapse view lays the springs canvas over the plug-in picture at 555..695 x 62..194 (of 720 x 400). The preset
 * menu hangs under the preset button (598,13 to 695,38) and is drawn into the picture below, so the coils lay on top
 * of the open menu.
 */
import { describe, expect, it } from 'vitest';
import * as springs from '../AelapseSpringsRenderer';

describe('The springs of the Aelapse view', () => {
  it('are not drawn over an open menu of the plug-in', () => {
    expect(springs.springsCoveredByMenu({ _aelapse_ui_menu_open: () => 1 })).toBe(true);
  });

  it('run while no menu is open', () => {
    expect(springs.springsCoveredByMenu({ _aelapse_ui_menu_open: () => 0 })).toBe(false);
  });

  it('run in a build that cannot tell whether a menu is open', () => {
    expect(springs.springsCoveredByMenu({})).toBe(false);
  });
});
