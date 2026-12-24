/**
 * TRACKER-BAR-TWO-ROWS: at 1440 px with both side panels open the bar under the pattern was 39 px too narrow and
 * "Fit all channels" lay under the right panel strip. The bar may take a second row at every window width.
 */
import { afterEach, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { PatternBottomBar } from '../PatternBottomBar';

afterEach(cleanup);

it('the bar under the pattern wraps at every width and has no fixed height', () => {
  const { container } = render(<PatternBottomBar />);
  const classes = [...container.querySelector('[data-pattern-footer]')!.classList];
  expect(classes).toContain('flex-wrap');
  expect(classes.filter((c) => c.includes('nowrap') || /(^|:)(max-)?h-/.test(c))).toEqual([]);
});
