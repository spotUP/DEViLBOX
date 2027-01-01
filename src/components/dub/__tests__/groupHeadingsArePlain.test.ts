/**
 * Owner 2027-01-01, option B of the question picture: the group headings of the Dub Deck's move rows are in plain
 * case and medium weight. They were "CLICK", "RATE", "HOLD" and "TOGGLE" in bold with letter spacing, against the
 * type rule of the standard theme (no capitals, no spacing, no weight above medium).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = readFileSync(resolve(__dirname, '../DubDeckStrip.tsx'), 'utf8');
const headings = [...src.matchAll(/<span\s+className="([^"]*)"\s+title="[^"]*"\s*>([^<]*) ▸<\/span>/g)].map((m) => ({ classes: m[1], name: m[2] }));

describe('Dub Deck: the headings of the move groups', () => {
  it('are the four groups, in plain case', () => {
    expect(headings.map((h) => h.name)).toEqual(['Click', 'Rate', 'Hold', 'Toggle']);
  });
  it('are 11 px, medium weight, with no letter spacing', () => {
    for (const { classes, name } of headings) {
      expect(classes, name).toContain('text-[11px]');
      expect(classes, name).toContain('font-medium');
      expect(classes, name).not.toMatch(/font-bold|font-semibold|uppercase|tracking-/);
    }
  });
});
