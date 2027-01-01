/**
 * Row MOBILE-TABLET-ALL-VIEWS: on a phone the instrument list was not drawn at all. The header opens it: since 2026-12-28 through the
 * instrument's name, the middle of the one-row phone header. Since 2027-01-01 the list is a part of the Instruments page, not a sheet.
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
vi.mock('@components/instruments/shared', async (original) => ({ ...(await original<object>()), TestKeyboard: () => null }));
vi.mock('@engine/ToneEngine', async (original) => ({ ...(await original<object>()), getToneEngine: () => engine }));

import { EditInstrumentModal } from '@components/instruments/EditInstrumentModal';
import { ToneEngine } from '@engine/ToneEngine';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useUIStore } from '@stores/useUIStore';

const synth = (id: number, name: string) => ({ id, name, type: 'synth', synthType: 'Synth', volume: -12, pan: 0, effects: [], parameters: {} }) as unknown as InstrumentConfig;
beforeEach(() => {
  vi.spyOn(ToneEngine, 'getInstance').mockReturnValue(engine as unknown as ToneEngine);
  useInstrumentStore.setState({ instruments: [synth(1, 'Bass line'), synth(2, 'Lead line')], currentInstrumentId: 1 });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); useUIStore.setState({ instrumentsPage: null }); });

const button = () => screen.queryByTitle('Choose, add, rename or delete an instrument');

it('a phone opens the list from the name in the header; a tap on an instrument selects it and the list stays, the back arrow closes it', async () => {
  Object.assign(size, { isPhone: true, isCoarsePointer: true, width: 390, height: 844 });
  render(<EditInstrumentModal isOpen onClose={() => {}} />);
  expect(screen.queryByText(/Lead line/), 'the list is not open yet').toBeNull();
  expect(button()!.querySelector('[data-instrument-name]')!.textContent).toBe('Bass line');
  fireEvent.click(button()!);
  fireEvent.click(await screen.findByText(/Lead line/));
  await waitFor(() => expect(useInstrumentStore.getState().currentInstrumentId).toBe(2));
  expect(document.querySelector('[data-phone-sub-page="Instruments"]'), 'the list stays open').not.toBeNull();
  fireEvent.click(screen.getByLabelText('Back'));
  await waitFor(() => expect(document.querySelector('[data-phone-sub-page]'), 'the list is closed').toBeNull());
  expect(button()!.querySelector('[data-instrument-name]')!.textContent).toBe('Lead line');
});

it('a tablet has the list at the side and no such button', () => {
  Object.assign(size, { isPhone: false, isCoarsePointer: true, width: 820, height: 1180 });
  const { container } = render(<EditInstrumentModal isOpen onClose={() => {}} />);
  expect(button()).toBeNull();
  const strip = screen.getByTitle('Show instrument list');
  expect(container.querySelector('.w-11')?.contains(strip), 'the closed list is as wide as its 44 px button').toBe(true);
  fireEvent.click(strip);
  expect(screen.getByText(/Lead line/)).toBeTruthy();
});
