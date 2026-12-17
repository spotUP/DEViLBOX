import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The pattern grid paints theme.colors.trackerRowEven (formatTheme.themeSnapshot `bg`), exposed as --color-tracker-row-even.
const PATTERN_BG = 'var(--color-tracker-row-even)';

describe('instrument lists use the pattern editor background (owner 2026-12-17)', () => {
  it('no look stylesheet paints the instrument list in another colour', () => {
    const files = ['src/index.css', ...readdirSync('src/styles').filter((f) => f.endsWith('.css')).map((f) => `src/styles/${f}`)];
    for (const file of files) {
      for (const [, selector, body] of readFileSync(file, 'utf8').matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
        if (!selector.includes('[data-instrument-list]')) continue;
        for (const [, value] of body.matchAll(/background(?:-color)?:\s*([^;]+);/g)) expect(value.trim(), `${file}: ${selector.trim()}`).toBe(PATTERN_BG);
      }
    }
  });

  it('the list components carry the pattern background class', () => {
    expect(readFileSync('src/components/instruments/InstrumentList.tsx', 'utf8')).toContain('data-instrument-list=""');
    for (const file of ['src/components/instruments/InstrumentList.tsx', 'src/components/tracker/FT2Toolbar/InstrumentSelector.tsx']) {
      expect(readFileSync(file, 'utf8'), file).toContain('bg-tracker-row-even');
    }
  });
});
