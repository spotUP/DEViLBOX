import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOTTOM_PANEL_MAX_HEIGHT } from '@components/ui/BottomPanel';

/**
 * "the dub deck needs to resize to fit the content vertically" (2026-09-22).
 *
 * The deck is a flex child of the tracker's editor column, and a flex child
 * shrinks below its own content unless told not to. So as the editor claimed
 * space the deck was squeezed and its lower rows were cut off — the same
 * defect the FT2 toolbar had in `688aacfd2`, where wrapped rows painted over
 * the controls beneath ("one yellow and one red on top of each other").
 *
 * happy-dom performs no layout, so this pins the contract rather than a
 * measured box: the deck is sized by its content, and the only height limit
 * is a last-resort cap for a deck taller than the window.
 */
const SRC = readFileSync(join(process.cwd(), 'src/components/dub/DubDeckStrip.tsx'), 'utf-8');

/** The box the editor column lays out: the wrapper that holds the resize handle and the gliding shell. */
const rootClasses = (): string => {
  const m = SRC.match(/<div ref=\{deckRef\} className="([^"]+)">/);
  expect(m, 'the deck root moved').not.toBeNull();
  return m![1];
};
/** The box sized by the expanded deck's content, which scrolls past the cap. */
const contentClasses = (): string => {
  const m = SRC.match(/contentClassName=\{\s*(?:foldedIntoBar \? 'hidden' : )?deckHidden\s*\? '[^']+'\s*: '([^']+)'/);
  expect(m, 'the deck content box moved').not.toBeNull();
  return m![1];
};

describe('the dub deck is sized by its content', () => {
  it('does not shrink below what it needs', () => {
    expect(
      rootClasses(),
      'a flex child without shrink-0 is squeezed by its siblings, cutting off its own rows'
    ).toContain('shrink-0');
  });

  it('keeps a last-resort cap so a tall deck cannot fill the window', () => {
    expect(contentClasses()).toContain('overflow-y-auto');
    expect(SRC, 'the cap every bottom panel shares').toMatch(/contentClassName=\{[^}]*overflow-y-auto[^'}]*' \+ BOTTOM_PANEL_MAX_HEIGHT\s*\}/);
  });

  it('reserves the scrollbar gutter, so a bar that appears takes no width from the deck', () => {
    // Owner 2026-12-17: "i think its scrollbars that moves the layout they pop up from time to time".
    expect(contentClasses()).toContain('[scrollbar-gutter:stable]');
  });

  it('the cap measures the editor column the deck sits in and leaves the pattern a piece of it', () => {
    // Plain `vh` on iOS is the height with the browser toolbar hidden, and the
    // viewport also counts the toolbar above the column. The column is the size
    // container (TrackerView), so the cap is in cqh.
    expect(BOTTOM_PANEL_MAX_HEIGHT, 'a bare vh unit is wrong on a phone').not.toMatch(/\dvh/);
    // Owner 2026-12-28, 1800 x 1169 window: the column is 906px and the pattern starts 190px into it.
    // 75% of the column was 680px of the 716px under the toolbar: 36px of pattern.
    const m = /^max-h-\[max\((\d+)rem,calc\(100cqh-(\d+)rem\)\)\]$/.exec(BOTTOM_PANEL_MAX_HEIGHT);
    expect(m, 'the cap is the column less a fixed room for the bars and the pattern').not.toBeNull();
    const cap = (column: number) => Math.max(Number(m![1]) * 16, column - Number(m![2]) * 16);
    expect(906 - 190 - cap(906), 'pattern height left on the owner screen').toBeGreaterThanOrEqual(140);
    expect(cap(906), 'room for the panel on the owner screen').toBeGreaterThanOrEqual(540);
    expect(cap(400), 'a short window still gets a panel').toBeGreaterThanOrEqual(200);
    // Measured 2026-12-28 at 1800 x 1004 with the AI and instrument panels open: the column is 716px, the cap 380px.
    expect(cap(716)).toBe(380);
    expect(716 - 190 - cap(716), 'pattern height left in the 716px column').toBeGreaterThanOrEqual(140);
  });

  it('draws the tabs in the last line of the header, not in a row of their own', () => {
    // The tab row was 28px (row and gap) of a deck that was 214px higher than its 380px panel.
    const header = SRC.slice(SRC.indexOf('<BottomPanelTitle>Dub Deck'), SRC.indexOf('<BottomPanelClose panel="dub"'));
    expect(header).toContain('data-testid="dub-deck-tabs"');
    expect(header.match(/role="tab"/g)).toHaveLength(1);
    expect(SRC.match(/role="tab"/g)).toHaveLength(1);
    // one header box, so the tabs wrap with the other controls
    expect(header).not.toMatch(/<div className="flex flex-wrap/);
  });
});

/**
 * The height sum of the Perform tab in the controller shape, from the source.
 *
 * Measured 2026-12-28 (column 1116 x 716, panel 380, X-Touch): grid rows 76.5 / 24 / 24 / 24 / 190 / 24 with
 * 2px gaps = 373, which was 33px more than the deck had, so the room is 340. The sum made before that had 64
 * for a knob and 160 for a card, because it counted font sizes and Tailwind classes that do not apply:
 *  - a knob label and value are lines of 1.5 x their font size unless the deck sets the leading, and
 *    `.knob-container` has its own gap;
 *  - `input[type="range"] { height: 20px }` in index.css beats a plain `h-3` (element and attribute against one
 *    class), so a slider row is 20px unless the height class is important.
 * happy-dom does no layout: this sum reads those facts from the source. The page measure stays the proof.
 */
describe('the Perform tab of the controller deck fits the 380px panel', () => {
  const CSS = readFileSync(join(process.cwd(), 'src/index.css'), 'utf-8');
  const SHAPED = readFileSync(join(process.cwd(), 'src/components/dub/ControllerShapedDeck.tsx'), 'utf-8');
  const KNOB = readFileSync(join(process.cwd(), 'src/components/controls/Knob.tsx'), 'utf-8');
  const ROOM = 340;
  const tw = (n: string) => Number(n) * 4; // a Tailwind spacing step is 4px
  const need = (m: RegExpMatchArray | null, what: string): RegExpMatchArray => {
    expect(m, `${what} moved`).not.toBeNull();
    return m!;
  };

  /** A small knob with label and value, as the deck draws it. */
  const knobHeight = (classes: string): number => {
    const sm = need(KNOB.match(/sm: \{ knob: (\d+), fontSize: (\d+)/), 'the small knob size');
    const body = Number(sm[1]);
    const font = Number(sm[2]);
    const cssGap = Number(need(CSS.match(/\.knob-container \{[^}]*?gap: (\d+)px/), '.knob-container gap')[1]);
    const gapClass = classes.match(/\[&_\.knob-container\]:gap-([\d.]+)/);
    const gap = gapClass ? tw(gapClass[1]) : cssGap;
    const line = (part: string, size: number) => (classes.includes(`[&_.knob-${part}]:leading-none`) ? size : size * 1.5);
    return line('label', font - 1) + gap + body + gap + line('value', font);
  };

  /** One Rvb or Swp row: the slider sets it. */
  const sliderHeight = (classes: string): number => {
    const important = classes.match(/(?:^|\s)!h-([\d.]+)/);
    return important ? tw(important[1]) : Number(need(CSS.match(/input\[type="range"\] \{[^}]*?height: (\d+)px/), 'the range height')[1]);
  };

  const tightClasses = need(SHAPED.match(/export const DECK_KNOB_TIGHT = '([^']+)'/), 'DECK_KNOB_TIGHT')[1];
  const card = SRC.slice(SRC.indexOf('const renderChannelCard = '), SRC.indexOf('const renderMasterStrip = '));
  const cardKnobColumn = need(card.match(/className=\{`(flex flex-col items-center gap-([\d.]+) flex-1 min-w-0 [^`]*)`\}/), 'the knob column of a card');
  const knobClasses = (own: string) => own.replace('${DECK_KNOB_TIGHT}', tightClasses);
  const grid = need(SHAPED.match(/className=\{`(grid gap-x-1\.5 gap-y-([\d.]+) flex-1 min-w-0[^`]*)`\}/), 'the left grid');

  const knobRow = knobHeight(knobClasses(grid[1]));
  const cardHeight = (): number => {
    const outer = need(card.match(/`flex flex-col items-stretch gap-([\d.]+) px-1\.5 py-([\d.]+) rounded border \$\{widthClass\}/), 'the card box');
    const sliders = [...card.matchAll(/<input\s+type="range"[\s\S]*?className="([^"]+)"/g)].map((m) => sliderHeight(m[1]));
    expect(sliders, 'Rvb and Swp').toHaveLength(2);
    const sliderGap = tw(need(card.match(/<div className="flex flex-col gap-([\d.]+) w-full">\s*<div className="flex items-center gap-0\.5 w-full min-w-0">/), 'the slider stack')[1]);
    const selects = 34; // two selects and their gap, measured
    const aim = 20;     // the small Aim button, measured
    const middle = knobHeight(knobClasses(cardKnobColumn[1])) + tw(cardKnobColumn[2]) + sliders[0] + sliderGap + sliders[1];
    return 2 + 2 * tw(outer[2]) + selects + tw(outer[1]) + middle + tw(outer[1]) + aim;
  };

  it('counts a knob as its line boxes and gaps, not its font sizes', () => {
    // 76.5 measured without the tight leading: 13.5 + 4 + 40 + 4 + 15
    expect(knobHeight('')).toBe(76.5);
    expect(knobRow).toBeLessThanOrEqual(64);
    expect(knobHeight(knobClasses(cardKnobColumn[1])), 'the knob in a card, in either deck layout').toBe(knobRow);
  });

  it('counts a slider row by the rule that wins', () => {
    expect(sliderHeight('flex-1 min-w-0 w-0 h-3 m-0'), 'a plain h-3 loses to input[type="range"]').toBe(20);
    // the thumb is 16px: rows closer than that run the thumbs into each other
    expect(sliderHeight('!h-3.5') + 2).toBeGreaterThanOrEqual(16);
  });

  it('sums to less than the room, with the knobs and every row in place', () => {
    const button = Number(need(SHAPED.match(/const BUTTON_ROW_TRACK = '([\d.]+)rem'/), 'the button row track')[1]) * 16;
    const rows = [knobRow, button, button, button, cardHeight(), button];
    const total = rows.reduce((a, b) => a + b, 0) + (rows.length - 1) * tw(grid[2]);
    // the old source sums to 371 here (373 measured)
    expect(total, `rows ${rows.join(' / ')}`).toBeLessThanOrEqual(ROOM - 8);
    // the knob stays the 40px small knob with its label and value: nothing was hidden to make room
    expect(card).toContain('<ChannelShapeKnob');
    expect(card).not.toMatch(/hideValue/);
    expect(KNOB).toMatch(/sm: \{ knob: 40,/);
  });
});

