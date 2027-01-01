/**
 * Owner 2027-01-01, option B of question-pixel-look-buttons-on-a-phone.png: in the pixel looks the buttons of a
 * phone are 44 px high. The order of 2026-12-13 ("all buttons needs to be the same height") made every control
 * 24 px, on a phone too, where a finger needs 44. A desktop keeps 24 px.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../card-look.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
/** The declarations of the rule whose selector matches. */
const rule = (selector: RegExp): string => {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (selector.test(m[1].trim())) return m[2];
  return '';
};

describe('the one control height of the pixel looks', () => {
  it('is 24 px unless the page says otherwise: every control takes it from one value', () => {
    const one = rule(/^\[data-format-treatments~="pixelGrid"\] body :is\(button, \[role="button"\][^{]*ft2-arrow\)$/);
    expect(one).toContain('height: var(--ft-control-height, 24px) !important');
    expect(one).toContain('min-height: 0 !important');
  });
  it('is 44 px on a phone, and only there', () => {
    expect(rule(/^html\[data-phone\]\[data-format-treatments~="pixelGrid"\] body$/)).toContain('--ft-control-height: 44px');
    // nothing else sets the value to 44: a desktop page has no data-phone
    expect(css.match(/--ft-control-height:\s*44px/g)?.length).toBe(1);
  });
  // Owner 2027-01-01: "Sideways channel heads stay at 31 px". The name is a button in that row; at the one height
  // it was 24 px in a row of 31, and would be 44 px hanging out of it.
  it('leaves the channel names of a phone held sideways to their row', () => {
    const grid = readFileSync(resolve(__dirname, '../../components/tracker/PatternEditorCanvas.tsx'), 'utf8');
    const names = grid.slice(grid.indexOf('data-channel-names'), grid.indexOf('Over the names that scroll under the row numbers'));
    expect(names).toContain('className="relative h-8 ');
    expect(names).toMatch(/<button key=\{i\} type="button" data-ui="button" data-ft-free-height=""/);
    expect(names).toContain('absolute bottom-0 top-0');
    expect(css).toMatch(/:not\(:has\(div, p, img, canvas, table\):not\(\.toggle-switch\), \[data-ft-free-height\]/);
  });
  it('stays 24 px on a drawn front panel and for the switch', () => {
    const kept = [...css.matchAll(/([^{}]+)\{([^{}]*--ft-control-height:\s*24px[^{}]*)\}/g)].map((m) => m[1].trim());
    expect(kept).toHaveLength(1);
    for (const part of ['[data-phone-front]', '[data-faceplate-frame]', '.db303-editor', '.toggle-switch']) expect(kept[0]).toContain(part);
  });
});
