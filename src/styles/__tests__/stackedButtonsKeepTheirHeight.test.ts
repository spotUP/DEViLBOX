/**
 * The pixel looks give every button one height (card-look.css, owner 2026-12-13: 24 px, on a phone 44 px). A button that stacks
 * two rows cannot stand in it: measured 2027-01-01 at 390 x 660 and 660 x 390 in the TFMX, FT2 and AHX looks, the
 * phone's view bar (icon over label) was 24 px high with its labels 5 to 6 px outside the button and half out of
 * the window, the view tiles of the menu hung 14 px out, and the sideways transport's BPM, Pattern and Octave
 * (name over value) 4 px. The rule now leaves out a button that is a column, or whose one child is.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const look = readFileSync('src/styles/card-look.css', 'utf8');
const rule = look.split('}').find((r) => /height:\s*var\(--ft-control-height, 24px\)\s*!important/.test(r) && /pixelGrid/.test(r) && /:is\(button/.test(r)) ?? '';
const keptOut = rule.slice(rule.indexOf('):not(:has('));

describe('pixel looks: the one button height and buttons that stack two rows', () => {
  it('leaves out a button that is a column and one whose child is a column', () => {
    expect(rule).not.toBe('');
    expect(keptOut).toContain('[class~="flex-col"]');
    expect(keptOut).toContain(':has(> [class~="flex-col"])');
    // what was kept out before stays out
    expect(keptOut).toContain('[data-ft-free-height]');
    expect(keptOut).toContain(':has(div, p, img, canvas, table)');
  });

  it('the stacked buttons of the phone are such columns', () => {
    const src = (f: string) => readFileSync(`src/components/${f}`, 'utf8');
    // view bar: icon over label
    expect(src('layout/MobileTabBar.tsx')).toMatch(/<button[\s\S]{0,400}flex flex-col items-center justify-center/);
    // a panel folded to an edge strip: arrow over its name
    expect(src('ui/CollapsedPanelStrip.tsx')).toMatch(/<button[\s\S]{0,200}flex flex-col items-center/);
  });
});
