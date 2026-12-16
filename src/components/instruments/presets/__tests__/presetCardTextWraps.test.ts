import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Cards live in a modal that needs many stores; the class contract is checked on the source.
const src = readFileSync(join(__dirname, '..', 'LoadPresetModal.tsx'), 'utf8');
const nameSpans = src.split('\n').filter((l) => l.includes('title={preset.name}'));

describe('preset card names', () => {
  it('wrap to two lines in both factory and user cards, never truncate', () => {
    expect(nameSpans).toHaveLength(2);
    for (const l of nameSpans) {
      expect(l).toContain('line-clamp-2');
      expect(l).not.toContain('truncate');
    }
  });

  it('stack the factory card name above its type: the Button is a row flexbox by default', () => {
    // Side by side, a wide bitmap theme font (Topaz) pushes both past the card edge.
    expect(src).toContain('text-left whitespace-normal flex-col min-w-0 overflow-hidden');
  });
});
