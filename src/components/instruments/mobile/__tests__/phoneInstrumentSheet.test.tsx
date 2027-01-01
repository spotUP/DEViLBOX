/**
 * Owner 2026-12-28: "The mobile version of devilbox have one major flaw the instrument list is hard to reach". On a
 * phone the list was only inside the instrument editor; now the bottom bar and the name above the grid open it.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { InstrumentConfig } from '@typedefs/instrument';

const size = vi.hoisted(() => ({ isPhone: true, isMobile: true, isCoarsePointer: true, width: 390, height: 844 }));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size, useResponsive: () => size }));
vi.mock('@hooks/useBreakpoint', async (original) => ({ ...(await original<object>()), useIsCoarsePointer: () => size.isCoarsePointer }));
vi.mock('@components/layout/NavBar', () => ({ NavBar: () => null }));
vi.mock('@components/layout/MobileMenu', () => ({ MobileMenu: () => null }));
vi.mock('@components/ai/AIPanel', () => ({ AIPanel: () => null }));
vi.mock('@hooks/useAgentLink', () => ({ useAgentLink: () => undefined }));

import { AppLayout } from '@components/layout/AppLayout';
import { MobileTransportBar } from '@components/tracker/mobile/MobileTransportBar';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';
import { useUIStore } from '@stores/useUIStore';

const synth = (id: number, name: string) => ({ id, name, type: 'synth', synthType: 'Synth', volume: -12, pan: 0, effects: [], parameters: {} }) as unknown as InstrumentConfig;
const PHONE = { isPhone: true, isMobile: true, isCoarsePointer: true, width: 390, height: 844 };
const edit = vi.fn();
const page = () => render(<AppLayout onShowInstruments={edit}><MobileTransportBar /></AppLayout>);
const row = (name: RegExp) => screen.getAllByText(name).map((el) => el.closest('[data-instrument-id]')).find(Boolean)!;
const listShown = () => document.querySelector('[data-instrument-list]') !== null;

beforeEach(() => {
  Object.assign(size, PHONE);
  useUIStore.setState({ activeView: 'tracker', showNewInstrumentBrowser: false });
  useInstrumentStore.setState({ instruments: [synth(1, 'Bass line'), synth(2, 'Lead line')], currentInstrumentId: 1 });
});
afterEach(() => { cleanup(); useMobilePanelStore.setState({ openPanelId: null }); edit.mockClear(); });

// Owner 2026-12-29: "When i tap an instrument in the list it opens it should only select it".
it('one tap in the bottom bar opens the whole list; a tap on a row selects it and nothing else: the list stays, no editor opens', () => {
  page();
  expect(listShown()).toBe(false);
  fireEvent.click(screen.getByText('Instruments').closest('button')!);
  expect(listShown()).toBe(true);
  fireEvent.click(row(/Lead line/));
  expect(useInstrumentStore.getState().currentInstrumentId).toBe(2);
  expect(listShown(), 'the list stays open').toBe(true);
  expect(edit).not.toHaveBeenCalled();
  // The selected row is plain to see, and the next tap selects again.
  expect(row(/Lead line/).className).toMatch(/bg-ft2-cursor/);
  fireEvent.click(row(/Bass line/));
  expect(useInstrumentStore.getState().currentInstrumentId).toBe(1);
  expect(row(/Lead line/).className).not.toMatch(/bg-ft2-cursor/);
});

it('each row has its own Edit button, 44 px, with the instrument in its name; it opens the editor on that instrument', () => {
  page();
  fireEvent.click(screen.getByText('Instruments').closest('button')!);
  const pencil = screen.getByLabelText('Edit Lead line');
  expect(pencil.className).toMatch(/min-w-\[44px\]/);
  expect(pencil.className).toMatch(/min-h-\[44px\]/);
  expect(document.querySelector('[data-phone-instrument-list]')!.className, 'the sheet does not narrow it').toMatch(/\[&_\[data-instrument-edit\]\]:!min-w-\[44px\]/);
  fireEvent.click(pencil);
  expect(useInstrumentStore.getState().currentInstrumentId).toBe(2);
  expect(edit).toHaveBeenCalledTimes(1);
  expect(listShown(), 'the editor takes the place of the list').toBe(false);
});

it('the name of the instrument above the grid opens the same list', () => {
  page();
  const name = screen.getByTitle('Open the instrument list');
  expect(name.textContent).toBe('01Bass line');
  expect(name.className).toMatch(/h-11/);
  fireEvent.click(name);
  expect(listShown()).toBe(true);
});

it('Edit closes the list and opens the editor; Add opens the browser for a new instrument', () => {
  page();
  fireEvent.click(screen.getByTitle('Open the instrument list'));
  fireEvent.click(screen.getByTitle('Edit current instrument'));
  expect(edit).toHaveBeenCalledTimes(1);
  expect(listShown()).toBe(false);
  fireEvent.click(screen.getByTitle('Open the instrument list'));
  fireEvent.click(screen.getByTitle('Add new instrument'));
  expect(useUIStore.getState().showNewInstrumentBrowser).toBe(true);
});

it('a phone held sideways has the entry in the rail; a tablet keeps its side list and has no entry', () => {
  Object.assign(size, { width: 844, height: 390 });
  page();
  expect(screen.getByRole('navigation', { name: 'Views' }).getAttribute('data-orientation')).toBe('rail');
  // The narrow rail shows icons alone; the entry keeps its name for a screen reader.
  expect(within(screen.getByRole('navigation', { name: 'Views' })).getByRole('button', { name: 'Instruments' })).toBeTruthy();
  cleanup();
  Object.assign(size, { isPhone: false, isMobile: false, width: 820, height: 1180 });
  page();
  expect(screen.queryByText('Instruments')).toBeNull();
  expect(screen.queryByTitle('Open the instrument list')).toBeNull();
});

// Seen in a browser at 320, 360 and 390 px wide (2026-12-28): rows were 68 px, the buttons shouted, half of every name was cut.
it('the sheet shows the list for a thumb: Add and Edit in plain letters, no channel column, rows without the blanket button height', () => {
  page();
  fireEvent.click(screen.getByTitle('Open the instrument list'));
  expect(screen.getByTitle('Add new instrument').textContent).toBe('Add');
  expect(screen.getByTitle('Edit current instrument').textContent).toBe('Edit');
  const headers = [...document.querySelectorAll('[data-instrument-list-header] button')].map((b) => b.textContent);
  expect(headers).toEqual(['#', 'Name', 'Type']);
  const frame = document.querySelector('[data-phone-instrument-list]')!.className;
  // Every button at 44 px made the row's menu button, and so the row, 68 px high.
  expect(frame).not.toMatch(/\[&_button\]/);
  expect(frame).toMatch(/\[&_\.instrument-list-item\]:!py-0/);
  expect(frame).toMatch(/\[&_\[data-instrument-list-actions\]_button\]:min-h-\[44px\]/);
});

it('the list opens with the chosen instrument in the middle', () => {
  useInstrumentStore.setState({ instruments: Array.from({ length: 40 }, (_, i) => synth(i + 1, `Voice ${i + 1}`)), currentInstrumentId: 30 });
  const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => undefined);
  page();
  scrolled.mockClear();
  fireEvent.click(screen.getByText('Instruments').closest('button')!);
  const centred = scrolled.mock.calls.findIndex(([how]) => (how as ScrollIntoViewOptions)?.block === 'center');
  expect(centred).toBeGreaterThanOrEqual(0);
  expect((scrolled.mock.contexts[centred] as HTMLElement).getAttribute('data-instrument-id')).toBe('30');
  scrolled.mockRestore();
});

// Each slot is as wide as its word needs, and the rest of the bar is shared out (phoneLabelsFitTheirButtons):
// a fixed share of 1.3 left "Instruments" 12 px short at 390.
it('the longest word of the bar has the widest slot, and no label wraps', () => {
  page();
  const slot = (name: string) => screen.getByText(name).closest('button')!.className;
  for (const name of ['Instruments', 'Browse']) {
    expect(slot(name)).toMatch(/flex-auto/);
    expect(slot(name)).toMatch(/min-w-\[44px\]/);
  }
  expect(screen.getByText('Instruments').className).toMatch(/whitespace-nowrap/);
});

it('the sheet closes on a 44 px button, and a drag on its title row pulls it down', () => {
  page();
  fireEvent.click(screen.getByTitle('Open the instrument list'));
  const shut = screen.getByLabelText('Close');
  expect(shut.className).toMatch(/h-11/);
  expect(shut.className).toMatch(/w-11/);
  const title = document.querySelector('[data-ui="bottom-sheet"] h3')!;
  expect(title.className).not.toMatch(/font-mono|font-semibold|font-bold|uppercase/);
  // jsdom's PointerEvent carries no coordinates: a MouseEvent of the same type does.
  const finger = (type: string, clientY: number) => new MouseEvent(type, { bubbles: true, cancelable: true, clientY });
  fireEvent(title, finger('pointerdown', 100));
  fireEvent(window, finger('pointermove', 700));
  fireEvent(window, finger('pointerup', 700));
  expect(listShown()).toBe(false);
  // A push up does not close it (the drag was upside down: up closed, down grew the sheet).
  fireEvent.click(screen.getByTitle('Open the instrument list'));
  fireEvent(document.querySelector('[data-ui="bottom-sheet"] h3')!, finger('pointerdown', 400));
  fireEvent(window, finger('pointermove', 100));
  fireEvent(window, finger('pointerup', 100));
  expect(listShown()).toBe(true);
});
