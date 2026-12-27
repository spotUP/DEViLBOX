/**
 * SEQ-PLUS-HEADER-BORDER-TOO-THICK: in the bevel looks the "SEQ" header and the "+" button of the order list had
 * the full button border (var(--ft-border)) and the raised inset shadow on top of it, one bevel pixel more than
 * every other button, which carries the border alone.
 */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const css = readFileSync('src/styles/card-look.css', 'utf8');
const block = (selector: string): string => {
  const at = css.indexOf(selector + ' {');
  expect(at).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf('}', at));
};

it('the order list header and add button have the border of a normal button, no second bevel line', () => {
  for (const sel of [
    '[data-format-treatments~="bevel"] [data-order-list] > :is(div:first-child, button)',
    '[data-format-treatments~="bevel"] [data-order-list] > button:active',
  ]) {
    expect(block(sel)).not.toContain('box-shadow');
  }
  expect(block('[data-format-treatments~="bevel"] [data-order-list] > :is(div:first-child, button)')).toContain('border: var(--ft-border) solid');
});
