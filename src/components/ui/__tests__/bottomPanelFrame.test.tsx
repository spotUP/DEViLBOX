/**
 * PANELS-DO-NOT-FIT / MIXER-DUBDECK-SAME-OPENING (owner 2026-12-28): the Mixer and the Dub Deck are one system.
 * They share one title bar and one close corner, a panel cut by its height cap says that it goes on, mixer
 * strips keep a least height instead of running out under the panel edge, and the deck's captions follow the
 * type rules. Limit: happy-dom does no layout, so heights are given to the scroller by hand here; the fit
 * itself is measured in the page.
 */
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, act, cleanup } from '@testing-library/react';
import { BOTTOM_PANEL_BAR, BottomPanelClose, BottomPanelMoreBelow } from '../BottomPanel';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf-8');
const DECK = read('src/components/dub/DubDeckStrip.tsx');
const MIXER = read('src/components/mixer/MixerPanel.tsx');

const sized = (el: Element, scrollHeight: number, clientHeight: number) => {
  Object.defineProperty(el, 'scrollHeight', { configurable: true, value: scrollHeight });
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: clientHeight });
};

describe('a bottom panel shows that it goes on below its edge', () => {
  beforeAll(() => {
    globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  });
  afterEach(cleanup);

  it('marks more below while the box it is in can scroll further, and not at the end', () => {
    const { getByTestId } = render(<div data-testid="box"><p>rows</p><BottomPanelMoreBelow /></div>);
    const box = getByTestId('box');
    const cue = getByTestId('panel-more-below');
    expect(cue.dataset.more).toBe('false');
    sized(box, 400, 160);
    act(() => { box.dispatchEvent(new Event('scroll')); });
    expect(cue.dataset.more).toBe('true');
    box.scrollTop = 240;
    act(() => { box.dispatchEvent(new Event('scroll')); });
    expect(cue.dataset.more).toBe('false');
  });

  it('on a phone the sign is a row of its own while there is more, solid, so it lies over no button; at the end it takes no room', () => {
    const { getByTestId } = render(<div data-testid="box"><p>rows</p><BottomPanelMoreBelow /></div>);
    const box = getByTestId('box');
    const cue = getByTestId('panel-more-below');
    const classes = () => cue.className.split(/\s+/);
    expect(classes()).toContain('h-0');
    expect(classes()).not.toContain('[html[data-phone]_&]:h-6');
    sized(box, 400, 160);
    act(() => { box.dispatchEvent(new Event('scroll')); });
    expect(classes()).toContain('[html[data-phone]_&]:h-6');
    const face = (cue.firstElementChild as HTMLElement).className.split(/\s+/);
    // Not the shade over the rows: no gradient, the panel's own surface, an edge above
    expect(face).toEqual(expect.arrayContaining(['[html[data-phone]_&]:h-6', '[html[data-phone]_&]:bg-none', '[html[data-phone]_&]:bg-dark-bgSecondary', '[html[data-phone]_&]:border-t']));
    // A desktop keeps the shade
    expect(face).toEqual(expect.arrayContaining(['h-8', 'bg-gradient-to-t']));
    box.scrollTop = 240;
    act(() => { box.dispatchEvent(new Event('scroll')); });
    expect(classes()).not.toContain('[html[data-phone]_&]:h-6');
  });

  it('watches the box before it when that box lays its children side by side', () => {
    const { getByTestId } = render(<div><div data-testid="row" /><BottomPanelMoreBelow after /></div>);
    const row = getByTestId('row');
    sized(row, 297, 120);
    act(() => { row.dispatchEvent(new Event('scroll')); });
    expect(getByTestId('panel-more-below').dataset.more).toBe('true');
  });

  it('is in the deck and behind the strips of the mixer', () => {
    expect(DECK).toContain('<BottomPanelMoreBelow');
    expect(MIXER).toMatch(/data-testid="mixer-strips"[\s\S]*?<BottomPanelMoreBelow after \/>/);
  });
});

describe('the Mixer and the Dub Deck share one title bar', () => {
  afterEach(cleanup);

  it('both draw BOTTOM_PANEL_BAR with the close button in its top corner', () => {
    expect(BOTTOM_PANEL_BAR).toContain('relative');
    expect(DECK).toMatch(/className=\{`\$\{BOTTOM_PANEL_BAR\} sticky top-0/);
    expect(MIXER).toContain('<div className={BOTTOM_PANEL_BAR}>');
    expect(DECK).toMatch(/<BottomPanelClose panel="dub"[^>]* corner \/>/);
    expect(MIXER).toMatch(/<BottomPanelClose panel="mixer"[^>]* corner \/>/);
  });

  it('a corner close button does not ride the end of a wrapping row', () => {
    const { getByRole } = render(<BottomPanelClose panel="mixer" title="the mixer" corner />);
    const classes = getByRole('button').className;
    expect(classes).toContain('absolute');
    expect(classes).not.toContain('ml-auto');
  });
});

describe('the deck follows the type rules and centres its values', () => {
  it('writes no caption in capitals in the header or the Bus tab', () => {
    const header = DECK.slice(DECK.indexOf('{/* Header row */}'), DECK.indexOf('<BottomPanelClose panel="dub"'));
    const bus = DECK.slice(DECK.indexOf('data-testid="dub-bus-settings"'));
    expect(header).not.toMatch(/\buppercase\b/);
    expect(bus).not.toMatch(/\buppercase\b|tracking-/);
    expect(bus).not.toMatch(/>(STYLE|ECHO|SHAPE|SUB|INTENSITY|VINYL)</);
    expect(bus).not.toMatch(/label="[A-Z]{2,}"/);
  });

  it('keeps a setting and its caption on one line', () => {
    const bus = DECK.slice(DECK.indexOf('data-testid="dub-bus-settings"'), DECK.indexOf('{/* One row of faders'));
    for (const caption of ['Style', 'Echo', 'Shape', 'Sub', 'Siren voice']) {
      expect(bus, caption).toMatch(new RegExp(`<span className="flex items-center gap-2 whitespace-nowrap">\\s*<span[^>]*>${caption}</span>`));
    }
  });

  it('lets the value of a card knob be as narrow as the card column, so it stands under the knob', () => {
    const card = DECK.slice(DECK.indexOf('const renderChannelCard = '), DECK.indexOf('const renderMasterStrip = '));
    expect(card).toContain('[&_.knob-value]:!min-w-0');
  });
});

describe('mixer strips keep a least height', () => {
  it('gives it to the scrolling channels and to the pinned blocks, in one row that scrolls up and down', () => {
    expect(MIXER).toMatch(/export const STRIP_MIN_HEIGHT = 'min-h-\[\d+px\]'/);
    expect(MIXER).toMatch(/data-testid="mixer-channels" className=\{`[^`]*\$\{STRIP_MIN_HEIGHT\}/);
    expect(MIXER).toMatch(/data-testid="mixer-pinned" className=\{`[^`]*\$\{STRIP_MIN_HEIGHT\}/);
    expect(MIXER).toMatch(/data-testid="mixer-strips" className="[^"]*overflow-auto/);
  });
});
