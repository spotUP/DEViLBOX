import { describe, it, expect } from 'vitest';
import { instrumentChipProps } from '../instrumentChip';

describe('instrumentChipProps', () => {
  it('tints with the instrument colour and drops the token colours', () => {
    const p = instrumentChipProps('#ff0000', 'text-text-muted');
    expect(p.className).not.toContain('text-text-muted');
    expect(p.style?.color).toBe('#ff0000');
    expect(String(p.style?.backgroundColor)).toContain('color-mix(in srgb, #ff0000');
  });
  it('falls back to the token classes with the same geometry when there is no colour', () => {
    const on = instrumentChipProps('#ff0000', 'x');
    const off = instrumentChipProps(undefined, 'text-text-muted');
    expect(off.style).toBeUndefined();
    expect(off.className).toBe(`${on.className} text-text-muted`);
    expect(off.className).not.toMatch(/font-bold|font-semibold/);
  });
});
