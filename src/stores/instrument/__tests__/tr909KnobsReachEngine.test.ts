/**
 * "909 knobs are still dead": the instrument editor sends every knob through updateInstrumentRealtime,
 * which has its own engine dispatch. It had no TR909 case (and no DrumMachine rebuild), so the store
 * took the new value and the running 909 kept the kit it was created with.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const triggers: Array<{ drum: string; params: Record<string, number> }> = [];
vi.mock('tone', async (importOriginal) => {
  class Node { connect() { return this; } disconnect() { return this; } dispose() { return this; } }
  class Gain extends Node { input = {}; }
  class Volume extends Node { volume = { value: 0 }; }
  // The store pulls real Tone via its effect chain; only the 909's own nodes are stubbed.
  return { ...(await importOriginal<object>()), Gain, Volume, getContext: () => ({ rawContext: {} }), now: () => 0 };
});
vi.mock('@engine/tr909/TR909Synth', () => ({
  TR909Synth: class { trigger(drum: string, _t: number, params: Record<string, number>) { triggers.push({ drum, params }); } },
}));

type Inst = { triggerAttack(n: string, t?: number, v?: number): void; applyConfig(c: unknown): void };
const live = new Map<number, Inst>();
const invalidated: number[] = [];
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({
    // Same contract as SynthParameterUpdates.updateComplexSynthParameters: applyConfig on the running instance.
    updateComplexSynthParameters: (id: number, config: unknown) => { live.get(id)?.applyConfig(config); },
    invalidateInstrument: (id: number) => { invalidated.push(id); },
  }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));

import { useInstrumentStore } from '@/stores';
import { createTR909Instrument } from '@engine/tr909/createTR909Instrument';
import type { InstrumentConfig } from '@typedefs/instrument';

const tr909 = { kick: { tune: 56, decay: 16, attack: 26 } };

beforeEach(() => {
  triggers.length = 0;
  invalidated.length = 0;
  live.clear();
  const cfg = { id: 1, name: '909', type: 'synth', synthType: 'TR909', volume: -12, pan: 0, tr909 } as unknown as InstrumentConfig;
  useInstrumentStore.setState({ instruments: [cfg, { id: 2, name: 'dm', type: 'synth', synthType: 'DrumMachine', volume: 0, pan: 0,
    drumMachine: { drumType: 'kick', machineType: '909' } } as unknown as InstrumentConfig] });
  live.set(1, createTR909Instrument(cfg) as unknown as Inst);
});

describe('909 knobs from the instrument editor reach the running engine', () => {
  it('TR909: a kick decay knob (updateInstrumentRealtime) is heard on the next hit', () => {
    useInstrumentStore.getState().updateInstrumentRealtime(1, { tr909: { ...tr909, kick: { ...tr909.kick, decay: 90 } } });
    live.get(1)!.triggerAttack('C4', 0, 1);
    expect(triggers.at(-1)).toMatchObject({ drum: 'kick', params: { decay: 90, tune: 56, attack: 26 } });
  });

  it('TR909: the same knob through updateInstrument is heard too', () => {
    useInstrumentStore.getState().updateInstrument(1, { tr909: { ...tr909, kick: { ...tr909.kick, tune: 10 } } });
    live.get(1)!.triggerAttack('C4', 0, 1);
    expect(triggers.at(-1)?.params.tune).toBe(10);
  });

  it('DrumMachine 909: a knob (updateInstrumentRealtime) reaches the running kick, another drum rebuilds it', () => {
    const applyConfig = vi.fn();
    live.set(2, { triggerAttack: vi.fn(), applyConfig });
    const drumMachine = { drumType: 'kick' as const, machineType: '909' as const, kick: {
      pitch: 60, pitchDecay: 50, tone: 50, toneDecay: 20, decay: 300, drive: 50, envAmount: 2.5, envDuration: 50, filterFreq: 3000 } };
    useInstrumentStore.getState().updateInstrumentRealtime(2, { drumMachine });
    expect(applyConfig).toHaveBeenCalledWith(expect.objectContaining({ kick: expect.objectContaining({ pitch: 60 }) }));
    expect(invalidated).not.toContain(2);
    useInstrumentStore.getState().updateInstrumentRealtime(2, { drumMachine: { ...drumMachine, drumType: 'snare' } });
    expect(invalidated).toContain(2);
  });
});
