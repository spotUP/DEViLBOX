/**
 * Since 2027-01-01 the editor is a page of its own on a phone: Escape there goes back from the synth browser or the
 * instrument list to the sound, and never leaves the page (a view is left through the bar of the views).
 *
 * Escape closes the topmost dialog only. Seen on a phone 2026-12-28: Escape inside Browse Synths closed the instrument
 * editor with it. Root cause: the browser is an overlay drawn by the editor with no key handling of its own, so the
 * editor's window listener was the only one to hear Escape. The list sheet had the same fault from the other side: it
 * heard Escape on the window, beside the editor's listener instead of before it.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';

const { size, engine } = vi.hoisted(() => ({
  size: { isPhone: true, isCoarsePointer: true, width: 390, height: 844 },
  engine: new Proxy({} as Record<string, unknown>, { get: (made, key: string) => (made[key] ??= vi.fn()) }),
}));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size, useResponsive: () => size }));
vi.mock('@components/instruments/editors', async (original) => ({ ...(await original<object>()), UnifiedInstrumentEditor: () => null }));
vi.mock('@components/instruments/shared', async (original) => ({ ...(await original<object>()), TestKeyboard: () => null, CategorizedSynthSelector: () => <div data-testid="synth-browser" /> }));
vi.mock('@engine/ToneEngine', async (original) => ({ ...(await original<object>()), getToneEngine: () => engine }));

import { EditInstrumentModal } from '@components/instruments/EditInstrumentModal';
import { useUIStore } from '@stores/useUIStore';
import { ToneEngine } from '@engine/ToneEngine';
import { useInstrumentStore } from '@stores/useInstrumentStore';

const synth = (id: number, name: string) => ({ id, name, type: 'synth', synthType: 'Synth', volume: -12, pan: 0, effects: [], parameters: {} }) as unknown as InstrumentConfig;
const closeEditor = vi.fn();
const editorOpen = () => closeEditor.mock.calls.length === 0;
/** Escape as the keyboard sends it: at the focused element, up through the document to the window. */
const escape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

beforeEach(() => {
  vi.spyOn(ToneEngine, 'getInstance').mockReturnValue(engine as unknown as ToneEngine);
  useInstrumentStore.setState({ instruments: [synth(1, 'Bass line'), synth(2, 'Lead line')], currentInstrumentId: 1 });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); closeEditor.mockClear(); useUIStore.setState({ showNewInstrumentBrowser: false, instrumentsPage: null }); });

for (const [name, at] of [['a phone', { isPhone: true, isCoarsePointer: true, width: 390, height: 844 }], ['a desktop', { isPhone: false, isCoarsePointer: false, width: 1440, height: 900 }]] as const) {
  it(`on ${name}, Escape in Browse Synths closes the browser and leaves the editor; a second Escape closes the dialog of a desktop, never the page of a phone`, () => {
    Object.assign(size, at);
    render(<EditInstrumentModal isOpen onClose={closeEditor} />);
    if (at.isPhone) { fireEvent.click(screen.getByLabelText('More')); fireEvent.click(screen.getByText('Browse Synths')); }
    else fireEvent.click(screen.getByText('Browse Synths'));
    expect(screen.getByTestId('synth-browser')).toBeTruthy();
    escape();
    expect(screen.queryByTestId('synth-browser')).toBeNull();
    expect(editorOpen(), 'the editor stays').toBe(true);
    escape();
    expect(closeEditor).toHaveBeenCalledTimes(at.isPhone ? 0 : 1);
  });
}

it('Escape in the instrument list of the phone page goes back to the sound and leaves the page', () => {
  Object.assign(size, { isPhone: true, isCoarsePointer: true, width: 390, height: 844 });
  render(<EditInstrumentModal isOpen onClose={closeEditor} />);
  fireEvent.click(screen.getByTitle('Choose, add, rename or delete an instrument'));
  expect(document.querySelector('[data-phone-sub-page="Instruments"]')).not.toBeNull();
  escape();
  expect(document.querySelector('[data-phone-sub-page]')).toBeNull();
  expect(editorOpen(), 'the editor stays').toBe(true);
});

it('Add Instrument in the phone header opens the dialog at once (no list was on screen to draw it); Escape closes it and the list it came with, not the editor', async () => {
  Object.assign(size, { isPhone: true, isCoarsePointer: true, width: 390, height: 844 });
  render(<EditInstrumentModal isOpen onClose={closeEditor} />);
  fireEvent.click(screen.getByLabelText('More'));
  fireEvent.click(screen.getByText('Add Instrument'));
  expect(await screen.findByRole('tablist', { name: 'Kind of instrument' })).toBeTruthy();
  escape();
  await waitFor(() => expect(screen.queryByRole('tablist')).toBeNull());
  expect(useUIStore.getState().showNewInstrumentBrowser).toBe(false);
  await waitFor(() => expect(document.querySelector('[data-phone-sub-page]'), 'the list that came with the dialog').toBeNull());
  expect(editorOpen(), 'the editor stays').toBe(true);
});
