import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * DUB-DECK-BAR-NOT-CENTERED (owner 2026-12-27): "the 3 small buttons are not correctly vertically
 * alignde dub deck is not centered vertically in the panel". The move, pop out and hide group stood
 * beside the deck, top-aligned to the strip, while the title sat below the bar's top border and
 * padding. The group now lives in the bar itself, in the same centred row as the title.
 */
const DECK = readFileSync(join(process.cwd(), 'src/components/dub/DubDeckStrip.tsx'), 'utf-8');

describe('the dub deck window buttons share the row of the title', () => {
  it('draws no bar at all while the deck is closed: its button is beside Mixer (2026-12-27)', () => {
    expect(DECK).toMatch(/deckHidden\s*\? 'hidden'\s*\n\s*: '(?:phone-touch )?flex flex-col/);
    // Claimed, not just absent: an unclaimed panel at home gets a 27px button row from the dock (panelWindowButtons).
    expect(DECK).toContain('{deckHidden ? <ClaimPanelButtons /> : (<>');
  });

  it('draws them in the open header row, before the title', () => {
    expect(DECK).toMatch(/<div className=\{`\$\{BOTTOM_PANEL_BAR\} [^`]*`\}>\s*<PanelBarButtons \/>\s*<BottomPanelTitle>Dub Deck<\/BottomPanelTitle>/);
  });
});

describe('the chop strip window buttons share its centred row', () => {
  it('draws them first in the bar', () => {
    const CHOP = readFileSync(join(process.cwd(), 'src/components/tracker/ChopStrip.tsx'), 'utf-8');
    expect(CHOP).toMatch(/<div className="flex items-center [^"]*">\s*(\{\/\*[^*]*\*\/\}\s*)?<PanelBarButtons \/>/);
  });
});
