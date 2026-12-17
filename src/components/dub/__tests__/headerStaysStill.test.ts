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
const HEADER = DECK.slice(headerStart, DECK.indexOf('{/* Tab bar', headerStart));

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
