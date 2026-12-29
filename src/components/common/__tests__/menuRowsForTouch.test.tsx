/**
 * Owner 2026-12-29, on the 28 px rows of the Category menu on a phone: "Taller in all menus". Every menu row is 44 px
 * under a finger (pointer: coarse); a mouse keeps the dense rows.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { CustomSelect } from '../CustomSelect';
import { TOUCH_ROW } from '../ContextMenu';

afterEach(cleanup);

it('each row of a select menu carries the 44 px rule for a coarse pointer, and only for that', () => {
  expect(TOUCH_ROW).toBe('[@media(pointer:coarse)]:min-h-[44px]');
  render(<CustomSelect value="a" onChange={() => {}} options={[{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }]} title="Pick" />);
  fireEvent.click(screen.getByTitle('Pick'));
  const rows = screen.getAllByRole('menuitem');
  expect(rows.map((r) => r.textContent)).toEqual(['Alpha', 'Beta']);
  for (const row of rows) {
    const classes = row.className.split(/\s+/);
    expect(classes).toContain(TOUCH_ROW);
    expect(classes, 'no height for a mouse').not.toContain('min-h-[44px]');
    expect(classes).toContain('py-1.5');
  }
});
