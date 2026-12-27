import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const look = readFileSync('src/styles/card-look.css', 'utf8');

describe('pixel looks: sortable column header', () => {
  it('fills the bordered header button with the face of the look and keeps its text off the border', () => {
    // the header of the shot is a bare button: no face, no border colour, no padding of its own
    const cell = readFileSync('src/components/common/SortHeaderCell.tsx', 'utf8');
    expect(cell).toMatch(/aria-sort=/);
    expect(cell).toMatch(/\bbg-transparent border-0 p-0\b/);
    const start = '[data-format-treatments~="pixelGrid"] body button[aria-sort] {';
    const at = look.indexOf(start);
    const rule = at < 0 ? '' : look.slice(at, look.indexOf('}', at));
    expect(rule).toContain('background: var(--ft-control-bg, var(--color-bg-tertiary));');
    expect(rule).toContain('border-color: var(--ft-control-border, var(--color-border-light));');
    expect(rule).toContain('color: var(--ft-control-text, var(--color-text-secondary));');
    // the sorted column holds an arrow, which the general gap rule skips: this one must not
    expect(rule).toContain('padding-left: 4px !important;');
    expect(rule).toContain('padding-right: 4px !important;');
    expect(rule).not.toContain(':has(');
    // tokens only
    expect(rule).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
});
