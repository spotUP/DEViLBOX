/**
 * A module song with 28 Sampler instruments that carry effects played at half
 * speed (2026-12-23): the module engine plays the samples, yet every preloaded
 * Sampler had its own silent effect chain joined to the output, 19 of them
 * reverbs, and Chrome rendered them all. A preloaded chain stays off the graph
 * until its instrument is played.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('tone', () => {
  class Gain { connect = vi.fn(); disconnect = vi.fn(); dispose = vi.fn(); }
  return { Gain, ToneAudioNode: class {}, getContext: () => ({ rawContext: { createAnalyser: () => ({}) } }) };
});
vi.mock('../../InstrumentFactory', () => ({
  InstrumentFactory: { createEffect: vi.fn(async () => ({ connect() {}, disconnect() {}, dispose() {} })) },
}));
vi.mock('../../InstrumentAnalyser', () => ({ InstrumentAnalyser: class {} }));
vi.mock('../../ChannelFilterManager', () => ({ getChannelFilterManager: () => ({}) }));
vi.mock('../connectAudio', () => ({ connectAudio: vi.fn() }));

import {
  buildInstrumentEffectChain, disposeInstrumentEffectChain, getInstrumentEffectAnalysers,
  restEffectChain, wakeEffectChain, type InstrumentEffectsContext,
} from '../InstrumentEffectsChain';

const KEY = (3 << 16) | 0xffff;
const master = {};
const fx = (id: string) => [{ id, type: 'Reverb', enabled: true, wet: 50, parameters: {} }] as never;
const inst = { connect: vi.fn(), disconnect: vi.fn() } as never;
let ctx: InstrumentEffectsContext;
const output = () => ctx.instrumentEffectChains.get(KEY)!.output;
const wake = () => wakeEffectChain(ctx.instrumentEffectChains, KEY);

describe('preloaded sampler effect chain', () => {
  beforeEach(() => {
    ctx = {
      instrumentEffectChains: new Map(), instrumentEffectNodes: new Map(), instrumentAnalysers: new Map(),
      instruments: new Map(), activeVoices: new Map(), instrumentOutputOverrides: new Map(),
      connectNativeSynth: vi.fn(), getInstrumentOutputDestination: () => master, channelFromKey: () => -1,
    } as unknown as InstrumentEffectsContext;
  });

  it('is built but not rendered until the instrument is played, then joins once', async () => {
    const built = buildInstrumentEffectChain(ctx, KEY, fx('a'), inst);
    restEffectChain(ctx, KEY);
    await built;
    expect(ctx.instrumentEffectNodes.size, 'effect parameters can be set while it rests').toBe(1);
    expect(output().connect).not.toHaveBeenCalled();
    expect(getInstrumentEffectAnalysers(ctx.instrumentEffectNodes, 'a')).toBeNull();

    wake(); wake();
    expect(output().connect).toHaveBeenCalledTimes(1);
    expect(output().connect).toHaveBeenCalledWith(master);
    expect(getInstrumentEffectAnalysers(ctx.instrumentEffectNodes, 'a')).not.toBeNull();
  });

  it('joins at the end of its build when the instrument is played before that', async () => {
    const built = buildInstrumentEffectChain(ctx, KEY, fx('a'), inst);
    restEffectChain(ctx, KEY);
    wake();
    await built;
    expect(output().connect).toHaveBeenCalledWith(master);
  });

  it('wakes the newest chain after an effect edit, and never a disposed one', async () => {
    const built = buildInstrumentEffectChain(ctx, KEY, fx('a'), inst);
    restEffectChain(ctx, KEY);
    await built;
    const old = output();
    await buildInstrumentEffectChain(ctx, KEY, fx('b'), inst);
    const edited = output();
    wake();
    expect(old.connect).not.toHaveBeenCalled();
    expect(edited.connect).toHaveBeenCalledTimes(1);

    restEffectChain(ctx, KEY);
    await buildInstrumentEffectChain(ctx, KEY, fx('c'), inst);
    const last = output();
    disposeInstrumentEffectChain(ctx, KEY);
    wake();
    expect(last.connect).not.toHaveBeenCalled();
  });

  it('plays an instrument without effects at once', async () => {
    const built = buildInstrumentEffectChain(ctx, KEY, [], inst);
    restEffectChain(ctx, KEY);
    await built;
    expect(output().connect).toHaveBeenCalledWith(master);
  });
});
