/**
 * In the bitmap fonts a letter is 8 px wide whatever the text size, so a label can be wider than a box that was
 * sized for Inter. Measured 2027-01-01 in the TFMX, FT2 and AHX looks: "Instruments" (88 px) stood in a 76 px tab of
 * the phone's view bar at 390 x 660, over by 12; "Pattern" (56) and "Octave" (48) stood in 52 and 44 px of the
 * sideways transport at 660 x 390, over by 4 each. A tab is now as wide as its own label plus an equal share of
 * what is left (after: Instruments 102 px inside, the narrowest tab 44 px wide), and a readout of the sideways
 * transport has its old width as a least width only (after: 64 and 56 px inside).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = (f: string) => readFileSync(`src/components/${f}`, 'utf8');

describe('phone labels in the bitmap fonts', () => {
  it('a tab of the view bar takes the width of its label, and never less than a finger', () => {
    const bar = src('layout/MobileTabBar.tsx');
    expect(bar).toContain("'flex-auto min-w-[44px]'");
    // no fixed share of the bar, and nothing that lets a tab shrink under its label first
    expect(bar).not.toMatch(/flex-\[1\.3\]/);
    expect(bar).not.toMatch(/'flex-1 min-w-0'/);
  });

  it('BPM, Pattern and Octave of the sideways transport grow with their name', () => {
    const bar = src('tracker/mobile/SidewaysTrackerBar.tsx');
    for (const [name, least] of [['BPM', '!min-w-14'], ['Pattern', '!min-w-14'], ['Octave', '!min-w-12']]) {
      const at = bar.indexOf(`opener('${name}'`);
      expect(at, name).toBeGreaterThan(0);
      const call = bar.slice(at, bar.indexOf('\n', at));
      expect(call, name).toContain(`'${least}'`);
      expect(call, name).not.toMatch(/'w-1[24]'/);
    }
    // the height of a finger stays
    expect(bar).toMatch(/TARGET = 'h-11 min-w-\[44px\]/);
  });

  it('the octave readout between the arrows of the keys row grows with its word', () => {
    // measured 2027-01-01 at 390 x 660 in the FT2 look: "Octave" 48 px in a 44 px box, under both arrows
    const keys = src('tracker/mobile/MobilePatternInput.tsx');
    const at = keys.indexOf('Octave <span');
    const box = keys.slice(keys.lastIndexOf('<span', at - 1), at);
    expect(box).toContain('min-w-11');
    expect(box).not.toMatch(/[" ]w-11[" ]/);
  });

  it('the paste rows of the Options sheet give every button the room of its word', () => {
    // measured 2027-01-01 in the FT2, AHX and TFMX looks: "Instrument" 5 px wider than its fifth of the row at
    // 390 x 660 and 7 px at 660 x 390, "Insert rows" 3 px at 660 x 390
    const bar = src('tracker/PatternBottomBar.tsx');
    expect(bar).toMatch(/const WORD_ROW = 'flex gap-1 [^']*\[&>\*\]:flex-auto'/);
    for (const title of ['Paste', 'Paste into']) expect(bar, title).toContain(`<SheetSection title="${title}" className={WORD_ROW}>`);
    expect(bar).not.toMatch(/title="Paste( into)?" className="grid grid-cols-/);
  });
});
