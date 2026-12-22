/**
 * update_instrument is a deep partial update: { wobbleBass: { osc2: { octave } } } dropped osc2's type, detune
 * and level (MCP-UPDATE-INSTRUMENT-SHALLOW, 2026-12-21). Lists are replaced whole.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@/engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => new Proxy({ stop: () => undefined, hasReplacedInstruments: false, replacedInstrumentIds: [] }, {
    get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined),
  }),
  peekTrackerReplayer: () => null,
}));
vi.mock('@engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => {
  const state = new Proxy({}, { get: () => () => Promise.resolve() });
  return { useInstrumentTypeStore: { getState: () => state } };
});

import { updateInstrument } from '../writeHandlers';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { DEFAULT_WOBBLE_BASS, type InstrumentConfig } from '@typedefs/instrument';

const read = () => useInstrumentStore.getState().getInstrument(1)!;

describe('update_instrument', () => {
  beforeEach(() => {
    useInstrumentStore.setState({ instruments: [{
      id: 1, name: 'Wobble', type: 'synth', synthType: 'WobbleBass', volume: -6, pan: 0,
      effects: [{ id: 'a' }, { id: 'b' }], wobbleBass: structuredClone(DEFAULT_WOBBLE_BASS),
    } as unknown as InstrumentConfig] });
  });

  it('a nested field keeps its neighbours at every depth', () => {
    expect(updateInstrument({ id: 1, updates: { wobbleBass: { osc2: { octave: 1 } } } })).toEqual({ ok: true });
    expect(read().wobbleBass).toEqual({ ...DEFAULT_WOBBLE_BASS, osc2: { ...DEFAULT_WOBBLE_BASS.osc2, octave: 1 } });
    expect(read().volume).toBe(-6);
  });

  it('a list replaces the list', () => {
    updateInstrument({ id: 1, updates: { effects: [{ id: 'c' }] } });
    expect(read().effects).toEqual([{ id: 'c' }]);
  });

  it('an unknown instrument is still an error', () => {
    expect(updateInstrument({ id: 99, updates: { volume: 0 } })).toHaveProperty('error');
  });
});
