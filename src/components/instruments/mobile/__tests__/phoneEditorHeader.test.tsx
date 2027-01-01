/**
 * Owner 2026-12-28, on the trial picture of the instrument editor's header on a phone: "Cool proceed". Nine buttons
 * in four ragged rows became one row; Rename, Browse Synths, Add Instrument, Save as Preset, Instrument Colour and
 * Pop Out are in its "…" menu.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';

const { size, engine } = vi.hoisted(() => ({
  size: { isPhone: true, isCoarsePointer: true, width: 390, height: 844 },
  engine: new Proxy({} as Record<string, unknown>, { get: (made, key: string) => (made[key] ??= vi.fn()) }),
}));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size, useResponsive: () => size }));
vi.mock('@components/instruments/editors', async (original) => ({ ...(await original<object>()), UnifiedInstrumentEditor: () => null }));
vi.mock('@components/instruments/shared', async (original) => ({ ...(await original<object>()), TestKeyboard: () => null, CategorizedSynthSelector: () => <div data-testid="synth-browser" /> }));
vi.mock('@components/instruments/presets', async (original) => ({ ...(await original<object>()), SavePresetDialog: () => <div data-testid="save-preset" /> }));
vi.mock('@components/effects/InstrumentEffectsModal', () => ({ InstrumentEffectsModal: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div data-testid="effects" /> : null) }));
vi.mock('@engine/ToneEngine', async (original) => ({ ...(await original<object>()), getToneEngine: () => engine }));

import { EditInstrumentModal } from '@components/instruments/EditInstrumentModal';
import { ToneEngine } from '@engine/ToneEngine';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useUIStore } from '@stores/useUIStore';

const synth = (id: number, name: string) => ({ id, name, type: 'synth', synthType: 'Synth', volume: -12, pan: 0, effects: [], parameters: {} }) as unknown as InstrumentConfig;
const PHONE = { isPhone: true, isCoarsePointer: true, width: 390, height: 844 };
const onClose = vi.fn();
const editor = () => render(<EditInstrumentModal isOpen onClose={onClose} />);
const header = () => document.querySelector('[data-phone-editor-header]') as HTMLElement | null;
const menu = () => screen.queryByRole('menu');
const openMenu = () => fireEvent.click(screen.getByLabelText('More'));
const current = () => { const s = useInstrumentStore.getState(); return s.instruments.find((i) => i.id === s.currentInstrumentId)!; };

beforeEach(() => {
  Object.assign(size, PHONE);
  vi.spyOn(ToneEngine, 'getInstance').mockReturnValue(engine as unknown as ToneEngine);
  useUIStore.setState({ showNewInstrumentBrowser: false });
  useInstrumentStore.setState({ instruments: [synth(1, 'Bass line'), synth(2, 'Lead line'), synth(3, 'A name that is much too long for any phone header to hold')], currentInstrumentId: 1 });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); onClose.mockClear(); useUIStore.setState({ instrumentsPage: null }); });

// Owner 2027-01-01: the editor is a page of its own on a phone. A view has no Close: the bar of the views leaves it.
it('the phone header is one row of five 44 px targets, none of the nine old buttons is beside it, and it has no Close', () => {
  editor();
  const row = header()!;
  expect(row.className).not.toMatch(/flex-wrap/);
  const targets = [...row.querySelectorAll(':scope > button')];
  expect(targets.map((b) => b.getAttribute('aria-label') ?? b.getAttribute('title'))).toEqual([
    'Previous instrument', 'Choose, add, rename or delete an instrument', 'Next instrument', 'Effects of this instrument', 'More',
  ]);
  expect(screen.queryByLabelText('Close')).toBeNull();
  for (const b of targets) expect(b.className, b.getAttribute('title') ?? '').toMatch(/\bh-11\b/);
  for (const gone of ['Browse Synths', 'Add Instrument', 'Save', 'Pop Out', 'Sound']) expect(screen.queryByText(gone), gone).toBeNull();
});

it('a long name is cut inside its button and pushes nothing out of the row', () => {
  useInstrumentStore.setState({ currentInstrumentId: 3 });
  editor();
  const name = header()!.querySelector('[data-instrument-name]')!;
  expect(name.className).toMatch(/truncate/);
  expect(name.closest('button')!.className).toMatch(/flex-1/);
  expect(name.closest('button')!.className).toMatch(/min-w-0/);
});

it('previous, next and Effects do what the desktop buttons do', () => {
  editor();
  fireEvent.click(screen.getByLabelText('Next instrument'));
  expect(current().id).toBe(2);
  fireEvent.click(screen.getByLabelText('Previous instrument'));
  fireEvent.click(screen.getByLabelText('Previous instrument'));
  expect(current().id, 'wraps to the last').toBe(3);
  fireEvent.click(screen.getByText('Effects'));
  expect(screen.getByTestId('effects')).toBeTruthy();
  expect(onClose).not.toHaveBeenCalled();
});

it('with one instrument only, previous and next are off', () => {
  useInstrumentStore.setState({ instruments: [synth(1, 'Only one')], currentInstrumentId: 1 });
  editor();
  expect((screen.getByLabelText('Previous instrument') as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByLabelText('Next instrument') as HTMLButtonElement).disabled).toBe(true);
});

it('the menu holds the six entries the row has no room for, and each one works', () => {
  editor();
  openMenu();
  expect(within(menu()!).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Rename', 'Browse Synths', 'Add Instrument', 'Save as Preset', 'Instrument Colour', 'Pop Out']);

  fireEvent.click(screen.getByText('Browse Synths'));
  expect(menu(), 'an entry closes the menu').toBeNull();
  expect(screen.getByTestId('synth-browser')).toBeTruthy();

  openMenu();
  fireEvent.click(screen.getByText('Add Instrument'));
  expect(useUIStore.getState().showNewInstrumentBrowser).toBe(true);
  act(() => useUIStore.setState({ showNewInstrumentBrowser: false }));

  openMenu();
  fireEvent.click(screen.getByText('Save as Preset'));
  expect(screen.getByTestId('save-preset')).toBeTruthy();

  openMenu();
  fireEvent.click(screen.getByText('Instrument Colour'));
  fireEvent.click(within(menu()!).getByLabelText('Colour #22c55e'));
  expect(current().color).toBe('#22c55e');
  expect(menu()).toBeNull();
  openMenu();
  fireEvent.click(screen.getByText('Instrument Colour'));
  fireEvent.click(screen.getByText('Reset to category colour'));
  expect(current().color).toBeUndefined();

  openMenu();
  fireEvent.click(screen.getByText('Pop Out'));
  expect(onClose, 'popping out leaves the page here').toHaveBeenCalled();
});

it('Rename turns the name into a field; Enter ends it', () => {
  editor();
  openMenu();
  fireEvent.click(screen.getByText('Rename'));
  const field = screen.getByLabelText('Instrument name') as HTMLInputElement;
  expect(field.value).toBe('Bass line');
  expect(document.activeElement).toBe(field);
  fireEvent.change(field, { target: { value: 'Sub' } });
  expect(current().name).toBe('Sub');
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(screen.queryByLabelText('Instrument name')).toBeNull();
  expect(header()!.querySelector('[data-instrument-name]')!.textContent).toBe('Sub');
  expect(onClose, 'Enter and Escape in the field do not reach the editor').not.toHaveBeenCalled();
});

it('the menu is reachable by keyboard: it takes the focus, arrows move, Escape closes it and gives the focus back', () => {
  editor();
  const more = screen.getByLabelText('More');
  expect(more.getAttribute('aria-haspopup')).toBe('menu');
  expect(more.getAttribute('aria-expanded')).toBe('false');
  openMenu();
  expect(more.getAttribute('aria-expanded')).toBe('true');
  const items = within(menu()!).getAllByRole('menuitem');
  expect(document.activeElement).toBe(items[0]);
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(items[1]);
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
  expect(document.activeElement, 'wraps').toBe(items[5]);
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(menu()).toBeNull();
  expect(document.activeElement).toBe(more);
  expect(onClose, 'Escape closed the menu, not the editor').not.toHaveBeenCalled();
});

it('a tap outside closes the menu and nothing else', () => {
  editor();
  openMenu();
  fireEvent.pointerDown(document.querySelector('[data-phone-editor-menu-backdrop]')!);
  expect(menu()).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  expect(current().id).toBe(1);
});

it('a phone held sideways has the row too; a tablet and a desktop keep their header', () => {
  Object.assign(size, { width: 844, height: 390 });
  editor();
  expect(header()).not.toBeNull();
  cleanup();
  Object.assign(size, { isPhone: false, isCoarsePointer: true, width: 820, height: 1180 });
  editor();
  expect(header()).toBeNull();
  for (const kept of ['Browse Synths', 'Add Instrument', 'Save', 'Pop Out', 'Sound', 'Effects', 'Close']) expect(screen.getAllByText(kept).length, kept).toBeGreaterThan(0);
  cleanup();
  Object.assign(size, { isPhone: false, isCoarsePointer: false, width: 1440, height: 900 });
  editor();
  expect(header()).toBeNull();
  expect(screen.getByText('Browse Synths')).toBeTruthy();
});
