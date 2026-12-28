/** The formula of a SuperCollider GUI action comes from a song's source and was run as page code. */
import { describe, it, expect } from 'vitest';
import { scTransform } from '../scTransform';

const g = globalThis as unknown as { __ran?: number };

describe('scTransform', () => {
  it.each([
    ['((value)*(10000-50))+50', 5025], ['value', 0.5], ['1 - value', 0.5], ['-value+.5', 0], ['value*2e2/4%7', 4],
    ['2**3**value', 2 ** 3 ** 0.5], ['3', 3],
  ])('%s', (source, out) => { expect(scTransform(source)?.(0.5)).toBeCloseTo(out, 10); });

  it.each(['globalThis.__ran=1', 'value,(globalThis.__ran=1)', 'value.constructor', 'value[0]', '(()=>1)()', '`x`', 'value value',
    '(value', 'values', '', '('.repeat(400)])('is not calculated: %s', (source) => {
    expect(scTransform(source)).toBeNull();
    expect(g.__ran).toBeUndefined();
  });
});
