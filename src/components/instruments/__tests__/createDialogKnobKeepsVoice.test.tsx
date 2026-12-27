/** A knob step in the create dialog cut the held preview note and loaded Vital and Surge again. */
import { act, cleanup, render, waitFor } from '@testing-library/react';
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
