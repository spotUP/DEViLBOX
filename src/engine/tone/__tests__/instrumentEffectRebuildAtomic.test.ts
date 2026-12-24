/**
 * Adding an effect used to disconnect the instrument and dispose the old chain
 * BEFORE creating the new effect nodes: a failed create left it silent, and two
 * quick rebuilds leaked a connected chain.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const live = { chains: 0 };

vi.mock('tone', () => {
  class Gain {
    constructor() { live.chains++; }
    connect() { return this; }
    disconnect() { return this; }
    dispose() { live.chains--; return this; }
  }
  return { Gain, ToneAudioNode: class {}, getContext: () => ({ rawContext: { createAnalyser: () => ({}) } }) };
});
vi.mock('../../InstrumentFactory', () => ({ InstrumentFactory: { createEffect: vi.fn() } }));
vi.mock('../../InstrumentAnalyser', () => ({ InstrumentAnalyser: class {} }));
vi.mock('../../ChannelFilterManager', () => ({
  getChannelFilterManager: () => ({ getInput: () => ({}), getOutput: () => ({}) }),
}));
vi.mock('../connectAudio', () => ({ connectAudio: vi.fn() }));

import { InstrumentFactory } from '../../InstrumentFactory';
import { buildInstrumentEffectChain, disposeInstrumentEffectChain, type InstrumentEffectsContext } from '../InstrumentEffectsChain';
import { useNotificationStore } from '@stores/useNotificationStore';

const KEY = 3 << 16;
const fx = (id: string) => [{ id, type: 'Reverb', enabled: true, wet: 50, parameters: {} }] as never;
const makeFx = () => ({ connect() {}, disconnect() {}, dispose() { live.chains--; } });

function makeCtx() {
  return {
    instrumentEffectChains: new Map(),
    instrumentEffectNodes: new Map(),
    instrumentAnalysers: new Map(),
    instruments: new Map(),
    instrumentOutputOverrides: new Map(),
    connectNativeSynth: vi.fn(),
    getInstrumentOutputDestination: () => ({}),
    channelFromKey: () => -1,
  } as unknown as InstrumentEffectsContext;
}

describe('atomic instrument effect rebuild', () => {
  beforeEach(() => {
    live.chains = 0;
    vi.mocked(InstrumentFactory.createEffect).mockReset();
  });

  it('a failed effect create keeps the old chain connected and registered', async () => {
    const ctx = makeCtx();
    const inst = { connect: vi.fn(), disconnect: vi.fn() };
    vi.mocked(InstrumentFactory.createEffect).mockImplementation(async () => makeFx() as never);
    await buildInstrumentEffectChain(ctx, KEY, fx('a'), inst as never);
    const old = ctx.instrumentEffectChains.get(KEY);
    inst.disconnect.mockClear();

    vi.mocked(InstrumentFactory.createEffect).mockRejectedValue(new Error('no model'));
    await buildInstrumentEffectChain(ctx, KEY, fx('b'), inst as never);

    expect(ctx.instrumentEffectChains.get(KEY)).toBe(old);
    expect(inst.disconnect).not.toHaveBeenCalled();
    expect(ctx.instrumentEffectNodes.size).toBe(1);
  });

  it('a failed FIRST effect create plays the instrument dry, says so, and a later rebuild adds the effects', async () => {
    const ctx = makeCtx();
    const inst = { connect: vi.fn(), disconnect: vi.fn() };
    const made = { connect() {}, disconnect: vi.fn(), dispose: vi.fn() };
    useNotificationStore.getState().clearAll();
    vi.mocked(InstrumentFactory.createEffect)
      .mockRejectedValueOnce(new Error('chunk failed'))
      .mockResolvedValueOnce(made as never);
    await buildInstrumentEffectChain(ctx, KEY, [...fx('a'), ...fx('b')] as never, inst as never);

    const dry = ctx.instrumentEffectChains.get(KEY);
    expect(dry, 'the instrument has a path to the output').toBeDefined();
    expect(inst.connect).toHaveBeenCalledWith(dry!.output);
    expect(dry!.effects).toEqual([]);
    expect(made.dispose, 'the effect that did load is not leaked').toHaveBeenCalledTimes(1);
    expect(useNotificationStore.getState().notifications.map((n) => n.type)).toEqual(['error']);

    vi.mocked(InstrumentFactory.createEffect).mockImplementation(async () => makeFx() as never);
    await buildInstrumentEffectChain(ctx, KEY, fx('a'), inst as never);
    expect(ctx.instrumentEffectChains.get(KEY)!.effects).toHaveLength(1);
    expect(inst.disconnect).toHaveBeenCalledWith(dry!.output);
  });

  it('two concurrent rebuilds leave exactly one chain and disconnect only the old input edge', async () => {
    const ctx = makeCtx();
    const inst = { connect: vi.fn(), disconnect: vi.fn() };
    vi.mocked(InstrumentFactory.createEffect).mockImplementation(async () => {
      await Promise.resolve();
      live.chains++;
      return makeFx() as never;
    });
    await Promise.all([
      buildInstrumentEffectChain(ctx, KEY, fx('a'), inst as never),
      buildInstrumentEffectChain(ctx, KEY, fx('b'), inst as never),
    ]);

    expect(ctx.instrumentEffectChains.size).toBe(1);
    expect(ctx.instrumentEffectNodes.size).toBe(1);
    // output gain + one effect remain alive; the first chain was disposed
    expect(live.chains).toBe(2);
    for (const call of inst.disconnect.mock.calls) expect(call.length).toBe(1);
  });

  it('an instrument disposed while its effects load leaves nothing behind, and the next one at its key gets its chain', async () => {
    const ctx = makeCtx();
    const old = { connect: vi.fn(), disconnect: vi.fn() };
    const next = { connect: vi.fn(), disconnect: vi.fn() };
    vi.mocked(InstrumentFactory.createEffect).mockImplementation(async () => {
      await Promise.resolve();
      live.chains++;
      return makeFx() as never;
    });
    const building = buildInstrumentEffectChain(ctx, KEY, fx('a'), old as never);
    await Promise.resolve();
    disposeInstrumentEffectChain(ctx, KEY); // the next song loads
    await building;
    expect(live.chains, 'nodes left by the replaced song').toBe(0);
    expect(ctx.instrumentEffectChains.size).toBe(0);
    expect(old.connect).not.toHaveBeenCalled();

    const again = buildInstrumentEffectChain(ctx, KEY, fx('a'), old as never);
    disposeInstrumentEffectChain(ctx, KEY);
    await Promise.all([again, buildInstrumentEffectChain(ctx, KEY, fx('b'), next as never)]);
    expect(live.chains).toBe(2);
    expect(ctx.instrumentEffectChains.size).toBe(1);
  });
});
