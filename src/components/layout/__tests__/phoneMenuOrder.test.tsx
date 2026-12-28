/**
 * The phone's menu, looked at in a browser on 2026-12-28: five screens long, Undo below the fold and Master Effects
 * forty rows down (owner: "I cant find the master fx in the mobile ui"), headings in bold capitals. What a hand
 * reaches for while it edits comes first now.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('@engine/ToneEngine', () => {
  const engine: unknown = new Proxy({}, { get: () => () => undefined });
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});
vi.mock('@components/midi/MIDIToolbarDropdown', () => ({ MIDIToolbarDropdown: () => null }));

import { MobileMenu } from '../MobileMenu';

afterEach(cleanup);

const noop = () => undefined;
const menu = (props: Partial<React.ComponentProps<typeof MobileMenu>> = {}) => render(
  <MobileMenu open onOpenChange={noop} onLoad={noop} onShowExport={noop} onShowInstruments={noop} onShowMasterFX={noop}
    onShowPatterns={noop} onShowDrumpads={noop} onShowPatternOrder={noop} onShowSettings={noop} onShowHelp={noop} {...props} />,
);
const list = () => document.querySelector('[data-mobile-menu-list]') as HTMLElement;
/** Position of a row or heading in the list, top to bottom. */
const place = (text: string) => [...list().querySelectorAll('h3,button')].findIndex((el) => el.textContent?.trim() === text);

it('Views, then Undo and Redo, then the editors and panels, then File', () => {
  menu();
  const headings = [...list().querySelectorAll('h3')].map((h) => h.textContent?.trim());
  expect(headings.slice(0, 4)).toEqual(['Views', 'Edit', 'Open', 'File']);
  // One "View" group only: the shared menu's. The phone's own rows of that name are the Open group now.
  expect(headings.filter((h) => h === 'View')).toHaveLength(1);
  for (const early of ['Undo', 'Redo', 'Instrument Editor', 'Master Effects', 'Pattern Order', 'Patterns', 'Drum Pads']) {
    expect(place(early), early).toBeGreaterThan(-1);
    expect(place(early), early).toBeLessThan(place('Load'));
  }
  expect(place('Master Effects')).toBeLessThan(place('Patterns'));
});

it('a row is at least 44 px and in the button size; no heading or label is in capitals or bold', () => {
  menu();
  const rows = [...list().querySelectorAll('button')].filter((b) => /Load|Share|Undo|Master Effects|Help|Save/.test(b.textContent ?? ''));
  expect(rows.length).toBeGreaterThan(5);
  for (const row of rows) expect(row.className, row.textContent ?? '').toMatch(/min-h-\[44px\]/);
  const shouting = [...document.querySelectorAll('[data-mobile-menu] *')].filter((el) => /\buppercase\b|font-bold|font-semibold|tracking-/.test(String(el.getAttribute('class'))));
  expect(shouting.map((el) => el.textContent)).toEqual([]);
});

it('Master Effects opens the master chain and closes the menu', () => {
  const onShowMasterFX = vi.fn();
  const onOpenChange = vi.fn();
  menu({ onShowMasterFX, onOpenChange });
  fireEvent.click(screen.getByText('Master Effects'));
  expect(onShowMasterFX).toHaveBeenCalledTimes(1);
  expect(onOpenChange).toHaveBeenCalledWith(false);
});
