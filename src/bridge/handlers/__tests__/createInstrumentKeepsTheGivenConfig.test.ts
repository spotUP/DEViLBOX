/**
 * create_instrument keeps the values the caller sends. The type defaults and the first factory
 * preset fill only what the caller left out; before 2026-12-22 they replaced the given synth block.
 */
import { describe, it, expect, vi } from 'vitest';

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

import { createInstrument } from '../writeHandlers';
import { useInstrumentStore } from '@/stores/useInstrumentStore';

function create(config: Record<string, unknown>) {
  const answer = createInstrument({ config });
  expect(answer.ok).toBe(true);
  return useInstrumentStore.getState().instruments.find((i) => i.id === answer.instrumentId)!;
}

describe('create_instrument', () => {
  it('keeps a partial synth block and fills the rest from the type defaults', () => {
    const plain = create({ name: 'Plain', synthType: 'WobbleBass' });
    expect(plain.wobbleBass?.osc1.level).toBeDefined();
    const level = plain.wobbleBass!.osc1.level - 37;

    const given = create({ name: 'Given', synthType: 'WobbleBass', volume: -21, wobbleBass: { osc1: { level } } });
    expect(given.name).toBe('Given');
    expect(given.volume).toBe(-21);
    expect(given.wobbleBass).toEqual({ ...plain.wobbleBass, osc1: { ...plain.wobbleBass!.osc1, level } });
  });

  it('keeps given Furnace chip values', () => {
    const plain = create({ name: 'Plain', synthType: 'FurnaceOPN' });
    const algorithm = (plain.furnace!.algorithm + 3) % 8;
    const given = create({ name: 'Given', synthType: 'FurnaceOPN', furnace: { algorithm } });
    expect(given.furnace).toEqual({ ...plain.furnace, algorithm });
  });

  it('turns a catalog variant key into its engine type and keeps the given values', () => {
    const inst = create({ name: 'Variant', synthType: 'WaveSabreSlaughter', volume: -21 });
    expect(inst.synthType).toBe('WaveSabreSynth');
    expect(inst.volume).toBe(-21);
    expect(inst.wavesabre).toBeDefined();
  });
});
