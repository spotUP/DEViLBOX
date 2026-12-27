/** A knob step in the create dialog cut the held preview note and loaded Vital and Surge again. */
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';

type Change = (updates: Partial<InstrumentConfig>) => void;
const { panel, engine } = vi.hoisted(() => ({
  panel: { change: null as unknown, instrument: null as unknown, onShown: null as (() => void) | null },
  engine: new Proxy({} as Record<string, ReturnType<typeof vi.fn>>, { get: (made, key: string) => (made[key] ??= vi.fn()) }),
}));
vi.mock('@components/instruments/editors', async (original) => ({
  ...(await original<object>()),
  UnifiedInstrumentEditor: (props: { instrument: unknown; onChange: unknown }) => {
    panel.change = props.onChange;
    panel.instrument = props.instrument;
    // runs after the commit, before the effects React keeps for later
    if (panel.onShown) { queueMicrotask(panel.onShown); panel.onShown = null; }
    return null;
  },
}));
vi.mock('@engine/ToneEngine', async (original) => ({ ...(await original<object>()), getToneEngine: () => engine }));
vi.mock('@components/instruments/shared', async (original) => ({ ...(await original<object>()), TestKeyboard: () => null }));

import { createTempInstrument, EditInstrumentModal } from '@components/instruments/EditInstrumentModal';
import { ToneEngine } from '@engine/ToneEngine';
import { useInstrumentStore } from '@stores/useInstrumentStore';

const change: Change = (updates) => (panel.change as Change)(updates);
const shown = () => panel.instrument as InstrumentConfig;

beforeEach(async () => {
  panel.change = null;
  vi.spyOn(ToneEngine, 'getInstance').mockReturnValue(engine as unknown as ToneEngine);
  render(<EditInstrumentModal isOpen createMode onClose={() => {}} />);
  await waitFor(() => expect(panel.change).toBeTruthy());
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it.each(['Vital', 'Surge', 'TB303'] as const)('%s: a knob step reaches the held preview note and does not build the synth again', (synthType) => {
  act(() => change({ ...createTempInstrument(synthType) }));
  engine.invalidateInstrument.mockClear();
  engine.updateComplexSynthParameters.mockClear();
  engine.updateTB303Parameters.mockClear();
  // two steps in one frame: the second must build on the first
  act(() => {
    if (synthType === 'TB303') {
      const tb303 = shown().tb303!;
      change({ tb303: { ...tb303, filter: { ...tb303.filter, cutoff: 0.4 } } });
      change({ volume: -20 });
    } else {
      change({ parameters: { knobs: { 5: 0.4 } } });
      change({ parameters: { knobs: { 5: 0.5 } } });
    }
  });
  const sent = synthType === 'TB303' ? engine.updateTB303Parameters : engine.updateComplexSynthParameters;
  expect(sent.mock.calls.every(([id]) => id === -1) && sent.mock.calls.length > 0, 'the preview voice gets the knob').toBe(true);
  expect(engine.invalidateInstrument).not.toHaveBeenCalled();
  if (synthType === 'TB303') expect([shown().tb303?.filter.cutoff, shown().volume]).toEqual([0.4, -20]);
  else expect(shown().parameters?.knobs).toEqual({ 5: 0.5 });
});

it('another synth type does build the preview again', () => {
  engine.invalidateInstrument.mockClear();
  act(() => change({ ...createTempInstrument('Vital') }));
  expect(engine.invalidateInstrument).toHaveBeenCalledWith(-1);
});

it('leaving the dialog stops the preview synth', () => {
  engine.invalidateInstrument.mockClear();
  cleanup();
  expect(engine.invalidateInstrument).toHaveBeenCalledWith(-1);
});

// GitHub run 52025632683: on a loaded machine the edit came before React ran its late effects, and was dropped.
it('an edit right after the panel appears is not dropped', async () => {
  cleanup();
  panel.change = null;
  const seen = new Promise<void>((resolve) => {
    panel.onShown = () => { change({ ...createTempInstrument('Surge') }); resolve(); };
  });
  render(<EditInstrumentModal isOpen createMode onClose={() => {}} />);
  await waitFor(() => expect(panel.change).toBeTruthy());
  await seen;
  await waitFor(() => expect(shown().synthType).toBe('Surge'));
});

// The reset to Sampler ran on every change of the instrument list, not only when the dialog opened.
const store = () => useInstrumentStore.getState();
const settle = () => act(async () => { for (let i = 0; i < 3; i++) await new Promise((done) => requestAnimationFrame(done)); });
const twoInstruments = () => act(() => {
  store().loadInstruments([1, 2].map((id) => ({ ...createTempInstrument('TB303'), id, name: `Song ${id}` })), { skipPreload: true });
  store().setCurrentInstrument(1);
});
const openEditor = async () => {
  cleanup();
  twoInstruments();
  const view = render(<EditInstrumentModal isOpen onClose={() => {}} />);
  await settle();
  return view;
};
const createDialogShown = () => screen.queryByText('CREATE INSTRUMENT') !== null;

it.each(['opened to create', 'opened on a song without instruments'])('%s: the chosen synth and its held note stay when a song instrument changes', async (way) => {
  if (way === 'opened to create') { twoInstruments(); await settle(); }
  else {
    cleanup();
    act(() => store().loadInstruments([], { skipPreload: true }));
    render(<EditInstrumentModal isOpen onClose={() => {}} />);
    await settle();
    expect(createDialogShown()).toBe(true);
  }
  act(() => change({ ...createTempInstrument('Vital') }));
  await settle();
  engine.invalidateInstrument.mockClear();
  if (way !== 'opened to create') { twoInstruments(); await settle(); } // a song arrives
  act(() => store().updateInstrument(1, { volume: -20 }));
  act(() => store().setCurrentInstrument(2));
  await settle();
  expect(store().instruments.find(({ id }) => id === 1)?.volume).toBe(-20);
  expect(createDialogShown(), 'the create dialog is still open').toBe(true);
  expect([shown().id, shown().synthType]).toEqual([-1, 'Vital']);
  expect(store().previewInstrument?.synthType).toBe('Vital');
  expect(engine.invalidateInstrument).not.toHaveBeenCalledWith(-1);
});

it('opening the create dialog again starts at Sampler', async () => {
  cleanup();
  twoInstruments();
  const view = render(<EditInstrumentModal isOpen createMode onClose={() => {}} />);
  await settle();
  act(() => change({ ...createTempInstrument('Vital') }));
  view.rerender(<EditInstrumentModal isOpen={false} createMode onClose={() => {}} />);
  await settle();
  view.rerender(<EditInstrumentModal isOpen createMode onClose={() => {}} />);
  await settle();
  expect(createDialogShown()).toBe(true);
  expect([shown().id, shown().synthType]).toEqual([-1, 'Sampler']);
});

it('the editor follows the chosen instrument, takes the first when it is gone, and offers a new one when none is left', async () => {
  await openEditor();
  expect(shown().id).toBe(1);
  act(() => store().setCurrentInstrument(2));
  await settle();
  expect([createDialogShown(), shown().id]).toEqual([false, 2]);
  act(() => store().deleteInstrument(2));
  await settle();
  expect([createDialogShown(), shown().id]).toEqual([false, 1]);
  act(() => store().loadInstruments([], { skipPreload: true }));
  await settle();
  expect([createDialogShown(), shown().id]).toEqual([true, -1]);
});
