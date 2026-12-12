import { describe, it, expect } from 'vitest';
import { glyphX } from '../glyph-atlas';

describe('glyphX', () => {
  // Fit scale 1.55 on a dpr 2 screen: a 10-unit bitmap font advances 31 device px, its atlas cell is 32.
  const dpr = 3.1;
  const advance = 10;

  it('keeps a three-character field inside its three-cell caret box', () => {
    const x = 66;
    const end = glyphX(x, 2, advance, dpr) + advance;
    expect(end - (x + 3 * advance)).toBeLessThan(1 / dpr);
  });

  it('puts every glyph on a whole device pixel without drift', () => {
    for (let i = 0; i < 40; i++) {
      const gx = glyphX(4, i, advance, dpr);
      expect(gx * dpr).toBeCloseTo(Math.round(gx * dpr), 6);
      expect(Math.abs(gx - (4 + i * advance))).toBeLessThanOrEqual(0.5 / dpr + 1e-9);
    }
  });
});
