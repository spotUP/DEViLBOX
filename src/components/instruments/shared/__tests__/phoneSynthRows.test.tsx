/**
 * Owner 2026-12-28, choosing a synth on a phone: "Rows as drawn" (one row per synth with icon, name and kind, where
 * two narrow columns broke names inside a word) and "One Category menu" (where the category buttons filled a screen
 * before the first synth). The same selector is Browse Synths and the Built-in tab of Add Instrument.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const size = vi.hoisted(() => ({ isPhone: true, isCoarsePointer: true, width: 390, height: 844 }));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size, useResponsive: () => size }));
vi.mock('@engine/ToneEngine', () => {
  const engine: unknown = new Proxy({}, { get: () => () => undefined });
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});

import { CategorizedSynthSelector } from '../CategorizedSynthSelector';
import { SYNTH_CATEGORIES } from '@constants/synthCategories';

const onSelect = vi.fn();
const browser = () => render(<CategorizedSynthSelector createMode onSelect={onSelect} />);
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-synth-type]')];
const shown = (cat: (typeof SYNTH_CATEGORIES)[number]) => cat.synths.filter((s) => s?.icon).length;

beforeEach(() => { Object.assign(size, { isPhone: true, isCoarsePointer: true, width: 390, height: 844 }); localStorage.clear(); });
afterEach(() => { cleanup(); onSelect.mockClear(); });

it('a phone shows each synth as one row: icon, whole name on one line, kind; no description, tags or picture', () => {
  browser();
  expect(rows().length).toBeGreaterThan(100);
  const first = SYNTH_CATEGORIES[0].synths.find((s) => s?.icon)!;
  const row = rows().find((r) => r.getAttribute('data-synth-type') === first.type)!;
  expect(row.hasAttribute('data-synth-row')).toBe(true);
  expect(row.className).toMatch(/min-h-\[48px\]/);
  expect(row.querySelector('svg')).not.toBeNull();
  const name = row.querySelector('[data-synth-name]')!;
  expect(name.textContent).toBe(first.name);
  expect(name.className).toMatch(/truncate/);
  expect(name.className).not.toMatch(/break-words/);
  expect(row.textContent).toBe(first.name + first.shortName);
  // The kind gives way where the name does not fit: one line high, wrapping, the second line not shown.
  const line = row.querySelector('[data-synth-name-line]')!;
  for (const c of ['flex-wrap', 'overflow-hidden', 'h-5']) expect(line.className.split(/\s+/)).toContain(c);
  expect(name.className).toMatch(/max-w-full/);
  expect(row.querySelector('[data-synth-kind]')!.className).not.toMatch(/truncate|max-w-\[/);
  expect(row.querySelector('img')).toBeNull();
  expect(document.body.textContent).not.toContain(first.description);
  expect(row.parentElement!.className).toMatch(/grid-cols-1/);
});

it('a row chooses the synth, by tap and by keyboard', () => {
  browser();
  const row = rows()[0];
  fireEvent.click(row);
  fireEvent.keyDown(row, { key: 'Enter' });
  expect(onSelect).toHaveBeenCalledTimes(2);
  expect(onSelect).toHaveBeenLastCalledWith(row.getAttribute('data-synth-type'));
});

it('the categories are one menu with their counts; the button names the chosen one and the list holds only it', () => {
  browser();
  const all = SYNTH_CATEGORIES.reduce((sum, cat) => sum + shown(cat), 0);
  const button = screen.getByTitle('Category');
  expect(button.textContent).toBe(`Category:All (${all})`);
  // No row of category buttons before the synths.
  for (const cat of SYNTH_CATEGORIES) expect(screen.queryByRole('button', { name: `${cat.name} (${shown(cat)})` }), cat.name).toBeNull();
  fireEvent.click(button);
  const second = SYNTH_CATEGORIES[1];
  const options = screen.getAllByRole('menuitem').map((o) => o.textContent);
  expect(options).toEqual([`All (${all})`, ...SYNTH_CATEGORIES.map((cat) => `${cat.name} (${shown(cat)})`)]);
  fireEvent.click(screen.getByRole('menuitem', { name: `${second.name} (${shown(second)})` }));
  expect(screen.getByTitle('Category').textContent).toBe(`Category:${second.name} (${shown(second)})`);
  expect(rows().length).toBe(shown(second));
  fireEvent.click(screen.getByTitle('Category'));
  fireEvent.click(screen.getByRole('menuitem', { name: `All (${all})` }));
  expect(rows().length).toBeGreaterThan(shown(second));
});

it('a tablet and a desktop keep the cards and the category buttons', () => {
  for (const wide of [{ isPhone: false, isCoarsePointer: true, width: 820, height: 1180 }, { isPhone: false, isCoarsePointer: false, width: 1440, height: 900 }]) {
    Object.assign(size, wide);
    browser();
    expect(document.querySelector('[data-synth-row]')).toBeNull();
    expect(screen.queryByTitle('Category')).toBeNull();
    const first = SYNTH_CATEGORIES[0];
    expect(screen.getByRole('button', { name: `${first.name} (${shown(first)})` })).toBeTruthy();
    expect(document.body.textContent).toContain(first.synths.find((s) => s?.icon)!.description);
    cleanup();
  }
});

it('Add Instrument on a phone opens at the top of the list, not at the synth in use', async () => {
  const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => undefined);
  localStorage.setItem('devilbox-synth-selector-scroll', '900');
  const { container } = browser();
  const list = container.firstElementChild as HTMLElement;
  list.scrollTop = 900;
  await new Promise((done) => requestAnimationFrame(() => done(null)));
  expect(list.scrollTop).toBe(0);
  expect(scrolled).not.toHaveBeenCalled();
  scrolled.mockRestore();
});
