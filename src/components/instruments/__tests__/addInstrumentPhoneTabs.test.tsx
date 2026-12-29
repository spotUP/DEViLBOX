/**
 * Add Instrument on a phone, seen at 390 px on 2026-12-28: the tab row stood in one line with the title, was cut at the
 * fourth tab ("Library" showed its icon only, VST not at all) and the tabs and Close were about 30 px high.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const size = vi.hoisted(() => ({ isPhone: true, isCoarsePointer: true, width: 390, height: 844 }));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size, useResponsive: () => size }));
vi.mock('@components/instruments/shared/CategorizedSynthSelector', () => ({ CategorizedSynthSelector: () => <div data-testid="tab-synth" /> }));
vi.mock('@components/instruments/presets', () => ({ LoadPresetModal: () => <div data-testid="tab-preset" /> }));
vi.mock('@components/instruments/SamplePackBrowser', () => ({ SamplePackBrowser: () => <div data-testid="tab-sample" /> }));
vi.mock('@components/instruments/AUPluginPicker', () => ({ AUPluginPicker: () => <div data-testid="tab-au" /> }));
vi.mock('@components/midi/NKSLibraryBrowser', () => ({ NKSLibraryBrowser: () => <div data-testid="tab-library" /> }));
vi.mock('@stores/useKontaktStore', () => {
  const state = { bridgeStatus: 'ready', connect: async () => undefined };
  return { useKontaktStore: Object.assign((sel: (s: typeof state) => unknown) => sel(state), { getState: () => state }) };
});

import { AddInstrumentDialog } from '@components/instruments/AddInstrumentDialog';

const onClose = vi.fn();
const dialog = () => render(<AddInstrumentDialog onClose={onClose} onCreateWithSynthType={() => {}} />);
const LABELS = ['Built-in', 'Presets', 'Samples', 'Library', 'VST'];

beforeEach(() => { Object.assign(size, { isPhone: true, isCoarsePointer: true, width: 390, height: 844 }); });
afterEach(() => { cleanup(); onClose.mockClear(); });

it('a phone has all five tabs in a row of their own, each a fifth of the width and 44 px high, with its whole name', () => {
  dialog();
  const row = screen.getByRole('tablist');
  expect(row.className).toMatch(/grid-cols-5/);
  expect(row.className).not.toMatch(/overflow-x|flex-wrap/);
  const tabs = within(row).getAllByRole('tab');
  expect(tabs.map((t) => t.textContent)).toEqual(LABELS);
  for (const tab of tabs) {
    expect(tab.className, tab.textContent ?? '').toMatch(/min-h-\[44px\]/);
    expect(tab.className, tab.textContent ?? '').toMatch(/min-w-0/);
  }
  // The title is not in the tabs' row: that is what pushed the fourth tab out.
  expect(row.contains(screen.getByText('Add Instrument'))).toBe(false);
});

it('every tab opens its page and is marked as the chosen one', () => {
  dialog();
  for (const [label, page] of [['Presets', 'tab-preset'], ['Samples', 'tab-sample'], ['Library', 'tab-library'], ['VST', 'tab-au'], ['Built-in', 'tab-synth']] as const) {
    const tab = screen.getByRole('tab', { name: label });
    fireEvent.click(tab);
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId(page)).toBeTruthy();
    expect(screen.getAllByRole('tab').filter((t) => t.getAttribute('aria-selected') === 'true')).toHaveLength(1);
  }
});

it('Close is a 44 px target', () => {
  dialog();
  const close = screen.getByLabelText('Close');
  expect(close.className).toMatch(/\bh-11\b/);
  expect(close.className).toMatch(/\bw-11\b/);
  fireEvent.click(close);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('a tablet and a desktop keep the tabs beside the title', () => {
  Object.assign(size, { isPhone: false, isCoarsePointer: false, width: 1440, height: 900 });
  dialog();
  expect(screen.queryByRole('tablist')).toBeNull();
  for (const label of LABELS) expect(screen.getByText(label).closest('button')!.getAttribute('aria-pressed')).not.toBeNull();
});
