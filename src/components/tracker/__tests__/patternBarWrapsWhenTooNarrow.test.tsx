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

// FOOTER-TOO-CLOSE-TO-EDGE: min-h only centres a single row; once the bar wraps to two rows the buttons lay on
// the top and bottom border. The bar needs its own padding on all four sides.
it('the buttons of the bar under the pattern keep a distance to every edge, also on two rows', () => {
  const { container } = render(<PatternBottomBar />);
  const classes = [...container.querySelector('[data-pattern-footer]')!.classList];
  expect(classes.some((c) => /^(p|px)-[1-9]/.test(c))).toBe(true);
  expect(classes.some((c) => /^(p|py)-[1-9]/.test(c))).toBe(true);
});
