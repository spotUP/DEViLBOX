import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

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
    const classes = contentClasses();
    expect(classes).toContain('overflow-y-auto');
    expect(classes).toMatch(/max-h-\[/);
  });

  it('reserves the scrollbar gutter, so a bar that appears takes no width from the deck', () => {
    // Owner 2026-12-17: "i think its scrollbars that moves the layout they pop up from time to time".
    expect(contentClasses()).toContain('[scrollbar-gutter:stable]');
  });

  it('the cap measures the editor column the deck sits in', () => {
    // Plain `vh` on iOS is the height with the browser toolbar hidden, and the
    // viewport also counts the toolbar above the column. The column is the size
    // container (TrackerView), so the cap is in cqh.
    const classes = contentClasses();
    expect(classes).toMatch(/max-h-\[\d+cqh\]/);
    expect(classes, 'a bare vh unit is wrong on a phone').not.toMatch(/max-h-\[\d+vh\]/);
  });
});
