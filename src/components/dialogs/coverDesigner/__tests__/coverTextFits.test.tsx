/**
 * Cover text overflowed in the designer: a theme with one font for the whole page also set the drawn covers in it
 * (Topaz at 16 px instead of the chosen font and size), and the small texts of the mockups had no fitting at all.
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { COVER_STYLES } from '../coverArt';
import { COVER_FONT_TABLE, coverFontRow, textWidth } from '../coverFonts';
import { DEFAULT_COVER_LOOK, EMPTY_SONG_DATA, type CoverDesign } from '../coverDesign';
import { CassetteMockup, CdMockup, FlatMockup, VinylMockup } from '../coverMockups';

const LONG = 'The Extraordinarily Long Named Orchestra of Gothenburg';
const design = (font: string): CoverDesign => ({
  ...DEFAULT_COVER_LOOK, style: COVER_STYLES[0].value, font,
  title: LONG, artist: LONG, label: LONG, year: '1994', catalogue: 'CATALOGUE-NUMBER-0000001', note: LONG,
});

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-format-treatments');
});

describe('cover text stays in its box', () => {
  it('no page-wide font rule of a theme reaches a drawn cover', () => {
    document.documentElement.setAttribute('data-theme', 'hardcore-wb13');
    document.documentElement.setAttribute('data-format-treatments', 'panelBevel pixelFont');
    const { container } = render(<div><p>panel text</p><FlatMockup design={design('style')} song={EMPTY_SONG_DATA} /></div>);
    const panel = container.querySelector('p')!;
    const drawn = Array.from(container.querySelectorAll('svg text, svg tspan'));
    expect(drawn.length).toBeGreaterThan(0);
    for (const el of drawn) expect(el.closest('[data-drawn-picture]')).toBeTruthy();
    for (const path of ['src/index.css', 'src/styles/hardcore.css', 'src/styles/pt23-components.css']) {
      const css = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      const rules = Array.from(css.matchAll(/([^{};]*\bbody \*[^{};]*)\{([^}]*)\}/g)).filter(([, , body]) => /font-(family|size)[^;]*!important/.test(body));
      const active = rules.map(([, selector]) => selector.trim()).filter((selector) => panel.matches(selector));
      expect(active.length, path).toBeGreaterThan(0);
      // Read as text: jsdom does not follow `:where(a b)` inside `:not`; that Chrome does was measured in the page.
      for (const selector of active) expect(selector.replaceAll('body *:not(:where([data-drawn-picture], [data-drawn-picture] *))', ''), path).not.toContain('body *');
    }
  });

  it('fits long names into the labels, the spine and the card of the mockups, in every font', () => {
    const mono = coverFontRow('jetbrains-mono')!;
    for (const { value } of COVER_FONT_TABLE) {
      const d = design(value);
      const row = coverFontRow(value)!;
      // [mockup, start of the text, width of the place it stands in]
      const places: [typeof VinylMockup, string, number][] = [
        [VinylMockup, LONG, 134.1], [CdMockup, LONG, 122.1], [CassetteMockup, `${LONG}  ${LONG}`, 560.1], [CassetteMockup, LONG, 334.1],
      ];
      for (const [View, start, width] of places) {
        const { container, unmount } = render(<View design={d} song={EMPTY_SONG_DATA} />);
        // The art itself has its own fitting (coverDesigner.test); here only what the mockup draws around it.
        const texts = Array.from(container.querySelectorAll('text')).filter((t) => !t.closest('[data-testid="cover-art"]') && t.textContent?.startsWith(start) && (start !== LONG || !t.textContent.startsWith(`${LONG}  `)));
        expect(texts.length).toBeGreaterThan(0);
        for (const t of texts) {
          const used = t.getAttribute('font-family')?.includes(mono.family) ? mono : row;
          expect(textWidth(t.textContent ?? '', used, Number(t.getAttribute('font-size'))), `${value} ${View.name}: ${t.textContent}`).toBeLessThanOrEqual(width);
        }
        unmount();
      }
    }
  });
});
