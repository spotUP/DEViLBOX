import { describe, it, expect } from 'vitest';
import { withAlpha } from '../controlColor';

describe('withAlpha', () => {
  it('tints every colour syntax a theme variable may hold', () => {
    expect(withAlpha('#f00', 0.5)).toBe('rgba(255,0,0,0.5)');
    expect(withAlpha('#ff8000', 0.25)).toBe('rgba(255,128,0,0.25)');
    expect(withAlpha('#ff800080', 0.25)).toBe('rgba(255,128,0,0.25)');
    expect(withAlpha('rgb(10, 20, 30)', 0.1)).toBe('rgba(10,20,30,0.1)');
    expect(withAlpha('rgba(10,20,30,0.9)', 0.1)).toBe('rgba(10,20,30,0.1)');
    expect(withAlpha('rgb(10 20 30 / 50%)', 0.1)).toBe('rgba(10,20,30,0.1)');
    expect(withAlpha('hsl(120, 100%, 50%)', 1)).toBe('rgba(0,255,0,1)');
    expect(withAlpha('hsl(240deg 100% 50% / 0.3)', 0.2)).toBe('rgba(0,0,255,0.2)');
  });
});
