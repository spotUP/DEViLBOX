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

  it('bevels every button a pixel look draws a border on, not only those with a border class', () => {
    // card-look.css borders every button and [role="button"] in a pixel look; the bevel colours must reach the same set
    const pixelBorder = read('src/styles/card-look.css').match(/\[data-format-treatments~="pixelGrid"\] body :is\(button, \[role="button"\][^{]*\{\s*border-width: var\(--ft-border\) !important/);
    expect(pixelBorder).not.toBeNull();
    const all = '[data-format-treatments~="bevel"][data-format-treatments~="pixelGrid"] body :is(button, [role="button"]):not(.toggle-switch, .switch3way-option, .ft2-arrow, .ft2-btn, [data-ui])';
    expect(css).toContain(`${all} {\n  border-color: var(--ft-control-border);`);
    expect(css).toContain(`${all}:is(:active:not(:disabled), [aria-pressed="true"], [aria-checked="true"]) {\n  border-color: var(--ft-control-border-active);`);
  });

  it('gives a control the pixel border lands on a side gap, so its text does not touch the border', () => {
    const look = read('src/styles/card-look.css');
    const start = look.indexOf('body :is(button, [role="button"], [data-ui="button"], [data-ui="select"], select):is([class~="px-0"]');
    expect(start).toBeGreaterThan(0);
    const rule = look.slice(start, look.indexOf('}', start));
    for (const tight of ['[class~="px-0.5"]', '[class~="p-0"]', '[class~="border-none"]', ':has(svg)']) expect(rule).toContain(tight);
    expect(rule).toContain('padding-left: 4px !important');
    expect(rule).toContain('padding-right: 4px !important');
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

  it('turns off the inline soft shadows and sheens of the master effects in every format look', () => {
    expect(css).toMatch(/\[data-format-treatments\] \{\s*--ft-soft-shadow: none;\s*--ft-soft-image: none;/);
    for (const file of ['src/components/effects/EffectChainCard.tsx', 'src/components/effects/EffectsEditor.tsx', 'src/components/effects/editors/index.tsx', 'src/components/effects/EffectParameterEditor.tsx', 'src/components/instruments/shared/SectionHeader.tsx']) {
      const source = read(file);
      // Every shadow or gradient literal sits inside a soft token (ENCLOSURE_SHADOW array entries are checked below)
      for (const line of source.split('\n').filter((l) => /['`](inset )?-?\d+p?x? -?\d+px|gradient\(/.test(l) && !/^\s*'[^']*',$/.test(l))) {
        expect(line, file).toMatch(/var\(--ft-soft-(shadow|image)/);
      }
    }
    expect(read('src/components/effects/editors/index.tsx')).toMatch(/ENCLOSURE_SHADOW = `var\(--ft-soft-shadow, /);
  });
});
