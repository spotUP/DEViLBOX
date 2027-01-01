/**
 * Owner 2027-01-01 (iPhone, Safari): "The instrument dialog needs to be it's own page on mobile", and asked what the
 * page shows first: "The sound". Instruments in the phone's bar lands straight in the editor of the current
 * instrument; its name at the top opens the list, a part of the same page with a back arrow. No dialog or sheet lies
 * over another view, and every way into the editor leads to the page. In the list a tap only selects (owner
 * 2026-12-29); the back arrow and the Edit buttons go to the sound.
 *
 * Before: the bar opened a sheet with the list over the tracker (2026-12-28), and Edit a fixed layer with a Close
 * button over that.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import type { InstrumentConfig } from '@typedefs/instrument';

const { size, engine, editorMounts } = vi.hoisted(() => ({
  size: { isPhone: true, isMobile: true, isCoarsePointer: true, width: 390, height: 844 },
  engine: new Proxy({} as Record<string, unknown>, { get: (made, key: string) => (made[key] ??= vi.fn()) }),
  editorMounts: { count: 0 },
}));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size, useResponsive: () => size }));
vi.mock('@hooks/useBreakpoint', async (original) => ({ ...(await original<object>()), useIsCoarsePointer: () => size.isCoarsePointer }));
vi.mock('@components/layout/NavBar', () => ({ NavBar: () => null }));
vi.mock('@components/layout/MobileMenu', () => ({ MobileMenu: () => null }));
vi.mock('@components/ai/AIPanel', () => ({ AIPanel: () => null }));
vi.mock('@hooks/useAgentLink', () => ({ useAgentLink: () => undefined }));
vi.mock('@components/instruments/editors', async (original) => ({
  ...(await original<object>()),
  UnifiedInstrumentEditor: ({ instrument }: { instrument: InstrumentConfig }) => {
    useEffect(() => { editorMounts.count += 1; }, []);
    return <div data-testid="sound">{instrument.name}</div>;
  },
}));
vi.mock('@components/instruments/shared', async (original) => ({ ...(await original<object>()), TestKeyboard: () => null }));
vi.mock('@engine/ToneEngine', async (original) => ({ ...(await original<object>()), getToneEngine: () => engine }));

import { AppLayout } from '@components/layout/AppLayout';
import { MobileTransportBar } from '@components/tracker/mobile/MobileTransportBar';
import { EditInstrumentModal } from '@components/instruments/EditInstrumentModal';
import { ToneEngine } from '@engine/ToneEngine';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useUIStore } from '@stores/useUIStore';

const synth = (id: number, name: string) => ({ id, name, type: 'synth', synthType: 'Synth', volume: -12, pan: 0, effects: [], parameters: {} }) as unknown as InstrumentConfig;
const PHONE = { isPhone: true, isMobile: true, isCoarsePointer: true, width: 390, height: 844 };
const ui = () => useUIStore.getState();

/** The app as App.tsx draws it: the Instruments page in place of the view while it is shown, else the tracker's bar. */
const Shell = () => {
  const page = useUIStore((s) => s.instrumentsPage);
  return (
    <AppLayout onShowInstruments={() => ui().openModal('instruments')}>
      {page ? <EditInstrumentModal isOpen onClose={ui().leaveInstrumentsPage} /> : <div data-testid="tracker"><MobileTransportBar /></div>}
    </AppLayout>
  );
};
const app = () => render(<Shell />);
const entry = (name: string) => within(screen.getByRole('navigation', { name: 'Views' })).getByText(name).closest('button')!;
const pageEl = () => document.querySelector<HTMLElement>('[data-instruments-page]');
const listPage = () => document.querySelector<HTMLElement>('[data-phone-sub-page="Instruments"]');
const row = (name: RegExp) => within(listPage()!).getAllByText(name).map((el) => el.closest('[data-instrument-id]')).find(Boolean) as HTMLElement;
const nameAtTheTop = () => screen.getByTitle('Choose, add, rename or delete an instrument');

beforeEach(() => {
  Object.assign(size, PHONE);
  editorMounts.count = 0;
  vi.spyOn(ToneEngine, 'getInstance').mockReturnValue(engine as unknown as ToneEngine);
  useUIStore.setState({ activeView: 'tracker', instrumentsPage: null, modalOpen: null, showNewInstrumentBrowser: false });
  useInstrumentStore.setState({ instruments: [synth(1, 'Bass line'), synth(2, 'Lead line')], currentInstrumentId: 1 });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('Instruments in the bar lands in the sound of the current instrument: a page in the flow, its entry lit, no Close', () => {
  app();
  expect(pageEl()).toBeNull();
  fireEvent.click(entry('Instruments'));
  expect(ui().instrumentsPage).toBe('sound');
  expect(screen.getByTestId('sound').textContent).toBe('Bass line');
  expect(listPage(), 'the sound first, not the list').toBeNull();
  // In the page's own flow: inside <main>, no fixed layer, and the view under it is not drawn.
  expect(document.querySelector('main')!.contains(pageEl())).toBe(true);
  expect(pageEl()!.closest('.fixed')).toBeNull();
  expect(screen.queryByTestId('tracker')).toBeNull();
  expect(document.querySelector('[data-ui="bottom-sheet"]')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByLabelText('Close')).toBeNull();
  // One entry of the bar is the page on screen.
  expect(entry('Instruments').getAttribute('aria-current')).toBe('page');
  expect(entry('Tracker').getAttribute('aria-current')).toBeNull();
});

it('another view leaves it, and coming back finds the same instrument; nothing of the view under it was changed', () => {
  useUIStore.setState({ activeView: 'drumpad' });
  useInstrumentStore.setState({ currentInstrumentId: 2 });
  app();
  fireEvent.click(entry('Instruments'));
  expect(ui().activeView, 'the view under the page').toBe('drumpad');
  expect(entry('Pads').getAttribute('aria-current')).toBeNull();
  fireEvent.click(entry('Pads'));
  expect(pageEl()).toBeNull();
  expect(ui().activeView).toBe('drumpad');
  expect(entry('Pads').getAttribute('aria-current')).toBe('page');
  fireEvent.click(entry('Instruments'));
  expect(screen.getByTestId('sound').textContent).toBe('Lead line');
  fireEvent.click(entry('Tracker'));
  expect(pageEl()).toBeNull();
  expect(ui().activeView).toBe('tracker');
});

it('the name at the top opens the list as a part of the page, with a back arrow; the sound under it stays mounted', () => {
  app();
  fireEvent.click(entry('Instruments'));
  expect(editorMounts.count).toBe(1);
  fireEvent.click(nameAtTheTop());
  expect(ui().instrumentsPage).toBe('list');
  expect(pageEl()!.contains(listPage()), 'inside the page, not a sheet over it').toBe(true);
  expect(document.querySelector('[data-ui="bottom-sheet"]')).toBeNull();
  expect(entry('Instruments').getAttribute('aria-current')).toBe('page');
  const back = within(listPage()!).getByLabelText('Back');
  expect(back.className).toMatch(/\bh-11\b/);
  expect(back.className).toMatch(/\bw-11\b/);
  // The sound is out of reach while the list has the page, and it is not built again afterwards.
  expect(screen.getByTestId('sound').closest('[inert]')).not.toBeNull();
  fireEvent.click(back);
  expect(ui().instrumentsPage).toBe('sound');
  expect(listPage()).toBeNull();
  expect(screen.getByTestId('sound').closest('[inert]')).toBeNull();
  expect(useInstrumentStore.getState().currentInstrumentId, 'back changes nothing').toBe(1);
  expect(editorMounts.count, 'the editor was not mounted again').toBe(1);
});

// Owner 2026-12-29: "When i tap an instrument in the list it opens it should only select it".
it('a tap on a row selects that instrument and nothing else: the list stays; the back arrow then goes to its sound', () => {
  app();
  fireEvent.click(entry('Instruments'));
  fireEvent.click(nameAtTheTop());
  fireEvent.click(row(/Lead line/));
  expect(useInstrumentStore.getState().currentInstrumentId).toBe(2);
  expect(ui().instrumentsPage, 'the list stays open').toBe('list');
  expect(listPage()).not.toBeNull();
  // The selected row is plain to see, and the next tap selects again.
  expect(row(/Lead line/).className).toMatch(/bg-ft2-cursor/);
  fireEvent.click(row(/Bass line/));
  expect(useInstrumentStore.getState().currentInstrumentId).toBe(1);
  expect(row(/Lead line/).className).not.toMatch(/bg-ft2-cursor/);
  expect(ui().instrumentsPage).toBe('list');
  fireEvent.click(row(/Lead line/));
  fireEvent.click(within(listPage()!).getByLabelText('Back'));
  expect(ui().instrumentsPage).toBe('sound');
  expect(listPage()).toBeNull();
  expect(screen.getByTestId('sound').textContent).toBe('Lead line');
});

it('the name of the instrument above the grid leads to the page, on its list', () => {
  app();
  const name = screen.getByTitle('Open the instrument list');
  expect(name.textContent).toBe('01Bass line');
  expect(name.className).toMatch(/h-11/);
  fireEvent.click(name);
  expect(ui().instrumentsPage).toBe('list');
  expect(listPage()).not.toBeNull();
  expect(screen.queryByTestId('tracker'), 'the list is not laid over the tracker').toBeNull();
  expect(entry('Instruments').getAttribute('aria-current')).toBe('page');
});

it('every Edit leads to the sound: Edit of the list, the Edit button of a row (44 px), and the editor opened from anywhere else', () => {
  app();
  fireEvent.click(screen.getByTitle('Open the instrument list'));
  const pencil = screen.getByLabelText('Edit Lead line');
  expect(pencil.className).toMatch(/min-w-\[44px\]/);
  expect(pencil.className).toMatch(/min-h-\[44px\]/);
  expect(document.querySelector('[data-phone-instrument-list]')!.className, 'the page does not narrow it').toMatch(/\[&_\[data-instrument-edit\]\]:!min-w-\[44px\]/);
  fireEvent.click(pencil);
  expect(useInstrumentStore.getState().currentInstrumentId).toBe(2);
  expect(ui().instrumentsPage).toBe('sound');
  fireEvent.click(nameAtTheTop());
  fireEvent.click(screen.getByTitle('Edit current instrument'));
  expect(ui().instrumentsPage).toBe('sound');
  // The tracker's Edit button, the menu, a long press: all of them ask for the editor the same way.
  fireEvent.click(entry('Tracker'));
  ui().openModal('instruments');
  expect(ui().modalOpen, 'no dialog on a phone').toBeNull();
  expect(ui().instrumentsPage).toBe('sound');
});

it('Add in the list opens the browser for a new instrument', () => {
  app();
  fireEvent.click(screen.getByTitle('Open the instrument list'));
  expect(screen.getByTitle('Add new instrument').textContent).toBe('Add');
  expect(screen.getByTitle('Edit current instrument').textContent).toBe('Edit');
  fireEvent.click(screen.getByTitle('Add new instrument'));
  expect(ui().showNewInstrumentBrowser).toBe(true);
});

it('a song without instruments shows an empty page that says so, with Add; no instrument is made unasked', () => {
  useInstrumentStore.setState({ instruments: [], currentInstrumentId: null });
  app();
  fireEvent.click(entry('Instruments'));
  const empty = document.querySelector<HTMLElement>('[data-instruments-empty]')!;
  expect(within(empty).getByText('This song has no instruments')).toBeTruthy();
  expect(screen.queryByTestId('sound')).toBeNull();
  expect(screen.queryByText(/create instrument/i), 'the create dialog of the desktop does not start by itself').toBeNull();
  const add = within(empty).getByText('Add Instrument').closest('button')!;
  expect(add.className).toMatch(/min-h-\[44px\]/);
  fireEvent.click(add);
  expect(ui().showNewInstrumentBrowser).toBe(true);
  expect(useInstrumentStore.getState().instruments).toHaveLength(0);
});

// Seen in a browser at 320, 360 and 390 px wide (2026-12-28): rows were 68 px, the buttons shouted, half of every name was cut.
it('the list is laid out for a thumb: no channel column, rows without the blanket button height', () => {
  app();
  fireEvent.click(screen.getByTitle('Open the instrument list'));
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
  app();
  scrolled.mockClear();
  fireEvent.click(screen.getByTitle('Open the instrument list'));
  const centred = scrolled.mock.calls.findIndex(([how]) => (how as ScrollIntoViewOptions)?.block === 'center');
  expect(centred).toBeGreaterThanOrEqual(0);
  expect((scrolled.mock.contexts[centred] as HTMLElement).getAttribute('data-instrument-id')).toBe('30');
  scrolled.mockRestore();
});

it('a phone held sideways has the view in the rail, beside the page; a tablet keeps its side list and the dialog', () => {
  Object.assign(size, { width: 844, height: 390 });
  app();
  const rail = screen.getByRole('navigation', { name: 'Views' });
  expect(rail.getAttribute('data-orientation')).toBe('rail');
  // The narrow rail shows icons alone; the entry keeps its name for a screen reader.
  const instruments = within(rail).getByRole('button', { name: 'Instruments' });
  fireEvent.click(instruments);
  expect(pageEl()).not.toBeNull();
  expect(pageEl()!.getAttribute('style'), 'in the flow beside the rail, not moved clear of it').toBeNull();
  expect(rail.parentElement!.contains(pageEl())).toBe(true);
  expect(instruments.getAttribute('aria-current')).toBe('page');
  fireEvent.click(within(rail).getByRole('button', { name: 'Tracker' }));
  expect(pageEl()).toBeNull();
  cleanup();
  Object.assign(size, { isPhone: false, isMobile: false, width: 820, height: 1180 });
  app();
  expect(screen.queryByText('Instruments')).toBeNull();
  expect(screen.queryByTitle('Open the instrument list')).toBeNull();
  ui().openModal('instruments');
  expect(ui().modalOpen).toBe('instruments');
  expect(ui().instrumentsPage).toBeNull();
});

// Each slot is as wide as its word needs, and the rest of the bar is shared out:
// a fixed share of 1.3 left "Instruments" 12 px short at 390.
it('no label of the bar wraps, and each slot takes the width of its word', () => {
  app();
  for (const name of ['Instruments', 'Browse']) {
    expect(entry(name).className).toMatch(/flex-auto/);
    expect(entry(name).className).toMatch(/min-w-\[44px\]/);
    expect(within(entry(name)).getByText(name).className).toMatch(/whitespace-nowrap/);
  }
});
