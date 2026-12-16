/**
 * Applying an effect preset in the instrument effect chain stores every preset value.
 *
 * Owner 2026-12-16: the MVerb "Small Room" preset on the TB-303 was not saved in
 * the .dbi. The panel had no onUpdateParameters, so the preset fell back to one
 * onUpdateParameter call per key; each call spread a stale effectsRef copy, so
 * only the last key reached the store.
 */
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { render, fireEvent, cleanup, screen, waitFor } from '@testing-library/react';
import { InstrumentEffectsPanel } from '../InstrumentEffectsPanel';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import '@engine/registry/effects/wasm';

afterEach(cleanup);
beforeEach(() => {
  useInstrumentStore.setState({
    instruments: [{
      id: 1, name: 'Test',
      effects: [{
        id: 'fx-mverb', category: 'wasm', type: 'MVerb', enabled: true, wet: 100,
        parameters: { damping: 0.5, density: 0.5, bandwidth: 0.5, decay: 0.7, predelay: 0, size: 0.8, gain: 1, mix: 0.4, earlyMix: 0.7 },
      }],
    } as unknown as InstrumentConfig],
    currentInstrumentId: 1,
  });
});

function Harness() {
  const effects = useInstrumentStore((s) => s.instruments.find((i) => i.id === 1)?.effects ?? []);
  return <InstrumentEffectsPanel instrumentId={1} instrumentName="Test" effects={effects} hideHeader />;
}

describe('Instrument FX panel preset', () => {
  it('Small Room on MVerb stores every preset value', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByText(/Presets/));
    fireEvent.click(screen.getByText('Small Room'));
    const params = () => useInstrumentStore.getState().instruments[0].effects[0].parameters;
    await waitFor(() => expect(params()).toMatchObject({ decay: 0.3, size: 0.3, mix: 0.2, earlyMix: 0.7, predelay: 0 }));
  });

  it('several single-key writes in one frame all reach the store', async () => {
    const { updateEffect } = useInstrumentStore.getState();
    updateEffect(1, 'fx-mverb', { parameters: { decay: 0.1 } });
    updateEffect(1, 'fx-mverb', { parameters: { size: 0.2 } });
    updateEffect(1, 'fx-mverb', { wet: 50 });
    await waitFor(() => expect(useInstrumentStore.getState().instruments[0].effects[0].wet).toBe(50));
    expect(useInstrumentStore.getState().instruments[0].effects[0].parameters)
      .toMatchObject({ decay: 0.1, size: 0.2, mix: 0.4, damping: 0.5 });
  });
});
