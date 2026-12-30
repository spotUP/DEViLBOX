/**
 * Phone tour fault F18: Save was the fifth full row of File, at y 779 of a list that shows 607 px, so every save began
 * with a scroll. The File rows are two to a row now, as Edit and Open are, and Save stands beside Load: with the two
 * rows of views, Edit and Open above it that is y 579 on a 390 x 660 phone.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

vi.mock('@engine/ToneEngine', () => {
  const engine: unknown = new Proxy({}, { get: () => () => undefined });
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});
vi.mock('@components/midi/MIDIToolbarDropdown', () => ({ MIDIToolbarDropdown: () => null }));

import { MobileMenu } from '../MobileMenu';

afterEach(cleanup);
const noop = () => undefined;

it('Save is beside Load, in the first row of File, and no File row is lost', () => {
  render(<MobileMenu open onOpenChange={noop} onLoad={noop} onShowExport={noop} onShowInstruments={noop} onShowMasterFX={noop}
    onShowPatterns={noop} onShowDrumpads={noop} onShowPatternOrder={noop} onShowSettings={noop} onShowHelp={noop} />);
  const file = document.querySelector('[data-menu-file-rows]') as HTMLElement;
  expect(file.className).toMatch(/\bgrid-cols-2\b/);
  const names = [...file.querySelectorAll('button')].map((b) => b.textContent?.trim());
  expect(names.slice(0, 2)).toEqual(['Load', 'Save']);
  for (const row of ['Save As...', 'Share', 'Export / Import', 'Play Pattern']) expect(names, row).toContain(row);
  for (const b of file.querySelectorAll('button')) expect(b.className, b.textContent ?? '').toMatch(/min-h-\[44px\]/);
  // Buttons before Save: five views, Undo and Redo, eight of Open, Load. More and Save leaves the first screen again.
  const list = document.querySelector('[data-mobile-menu-list]') as HTMLElement;
  const before = [...list.querySelectorAll('button')].findIndex((b) => b.textContent?.trim() === 'Save');
  expect(before).toBeLessThanOrEqual(16);
});
