import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe('bevel looks: boxes and dense rows', () => {
  const css = read('src/styles/treatment-tokens.css');

  it('raises boxes with a full token border, but not the sunken lists and value boxes', () => {
    const rule = css.match(/\[data-format-treatments~="bevel"\] \[class~="border"\]:where\([^{]*\{[^}]*\}/)?.[0] ?? '';
    expect(rule).toContain('border-color: var(--ft-control-border)');
    expect(rule).toContain('box-shadow: var(--ft-raised-shadow)');
    for (const well of ['.ft2-numeric-value', '[data-order-list]', '[data-instrument-list]', 'input']) expect(rule).toContain(well);
  });

  it('keeps the etched groove off the rows of a dense table', () => {
    expect(css).toContain('[data-dense-rows] *');
    expect(read('src/components/musicline/MusicLineArpeggioEditor.tsx')).toContain('data-dense-rows');
  });

  it('gives a MusicLine effect row the same border on and off', () => {
    const source = read('src/components/instruments/controls/MusicLineControls.tsx');
    const header = source.slice(source.indexOf('function FxModuleHeader'), source.indexOf('{/* Enable checkbox */}'));
    expect(header).toContain('rounded border border-dark-border');
    expect(header).not.toMatch(/border: `/);
  });
});
