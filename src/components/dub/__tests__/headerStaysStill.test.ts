import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * DUB-DECK-PT-JUMP / DUB-DECK-PT-BUTTONS (owner 2026-12-17): switching the dub
 * bus on mounted the live sliders, the mic fader and the "Whole Mix" badge, and
 * relabelled toggles from OFF to ON, so the deck reflowed and the editor above
 * it jumped. Inline buttons also missed the card looks' button face.
 */
const DECK = readFileSync(join(process.cwd(), 'src/components/dub/DubDeckStrip.tsx'), 'utf-8');
const headerStart = DECK.indexOf('{/* Header row */}');
// The header and, since 2026-12-28 ("Header to Bus tab"), the settings row of the Bus tab that came out of it.
const settingsStart = DECK.indexOf('data-testid="dub-bus-settings"');
const HEADER = DECK.slice(headerStart, DECK.indexOf('{/* Tab bar', headerStart))
  + DECK.slice(settingsStart, DECK.indexOf('{/* One row of faders', settingsStart));

describe('the dub deck keeps its layout when the bus switches on', () => {
  it('mounts nothing on busEnabled, micActive or the whole-mix flag', () => {
    expect(DECK).not.toMatch(/\{busEnabled && \(/);
    expect(DECK).not.toMatch(/\{micActive && \(/);
    expect(DECK).not.toMatch(/\{sendsFeedWholeMix && \(/);
  });

  it('gives no header button an on/off label', () => {
    expect(HEADER).not.toMatch(/\? '(ON|OFF|armed|off)'/);
  });
});

describe('the dub deck buttons are design-system Buttons', () => {
  it('has no inline <button> in the header row', () => {
    expect(headerStart).toBeGreaterThan(-1);
    expect(HEADER).not.toContain('<button');
  });

  it('marks every header toggle with aria-pressed so the card looks draw its on state', () => {
    const toggles = HEADER.match(/variant=\{[^}]+\? 'primary' : 'default'\}/g) ?? [];
    const pressed = HEADER.match(/aria-pressed=\{/g) ?? [];
    expect(toggles.length).toBeGreaterThan(5);
    expect(pressed.length).toBe(toggles.length);
  });
});

/**
 * DUB-DECK-PT-3 (owner 2026-12-17): "something appears from time to time and
 * stays a second". A move that drives the echo rate breaks the bus preset match
 * for its length; the preset picker's label and Delete button changed width, the
 * wrapping header re-wrapped and the deck grew. Limit: source contract only,
 * happy-dom does no layout, so this cannot measure a height.
 */
describe('nothing in the deck changes size on a timer', () => {
  const BAR = readFileSync(join(process.cwd(), 'src/components/dub/DubBusPresetBar.tsx'), 'utf-8');
  const SHAPED = readFileSync(join(process.cwd(), 'src/components/dub/ControllerShapedDeck.tsx'), 'utf-8');

  it('gives the bus preset picker a fixed width and an always-mounted Delete', () => {
    expect(BAR).toMatch(/<CustomSelect\s+className="w-\d+ shrink-0 overflow-hidden[ "]/);
    expect(BAR).not.toMatch(/\{userMatch && \(/);
    expect(BAR).toContain("className={userMatch ? undefined : 'invisible'}");
  });

  it('lets no horizontal scroller in the deck draw a scrollbar track', () => {
    for (const src of [DECK, SHAPED]) {
      const scrollers = src.match(/className="[^"]*overflow-x-auto[^"]*"/g) ?? [];
      expect(scrollers.length).toBeGreaterThan(0);
      for (const s of scrollers) expect(s).toContain('scrollbar-hidden');
    }
  });
});
