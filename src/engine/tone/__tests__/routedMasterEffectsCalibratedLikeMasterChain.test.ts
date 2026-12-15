/**
 * MASTER-FX-CHANNEL-TARGET-QUIET (owner, 2026-12-15): two master effects aimed
 * at channel 1 make that channel very quiet once the second one is targeted.
 * The isolation slot chained the routed effects by hand, so they lost the level
 * calibration and bass lock assembleMasterFxGraph gives the same effect on the
 * master chain (SpringReverb at 100 % wet: bass into the springs, -4.5 dB).
 * A routed effect must be wired by the master chain's own graph.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type * as Tone from 'tone';

vi.mock('../../factories/EffectFactory', () => ({
  createEffect: vi.fn(async () => ({ input: {}, output: {}, connect: vi.fn(), disconnect: vi.fn(), dispose: vi.fn() })),
}));
vi.mock('../connectAudio', () => ({ connectAudio: vi.fn() }));
vi.mock('../masterFxGraph', () => ({
  assembleMasterFxGraph: vi.fn(() => ({ input: { dispose: vi.fn(), disconnect: vi.fn() }, output: { dispose: vi.fn(), disconnect: vi.fn() }, chain: [], bassLocked: [], owned: [] })),
}));

import { ChannelRoutedEffectsManager } from '../ChannelRoutedEffects';
import { assembleMasterFxGraph } from '../masterFxGraph';

const fx = (id: string, type: string) => ({ id, category: 'wasm', type, enabled: true, wet: 100, parameters: {} }) as never;

function fakeEngine() {
  return {
    isAvailable: () => true,
    maxIsolationSlots: () => 16,
    getWorkletNode: () => ({ connect: vi.fn(), disconnect: vi.fn(), port: { postMessage: vi.fn() } }),
    getAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }) }),
    addIsolation: vi.fn(), removeIsolation: vi.fn(),
  };
}

const graphCalls = () => vi.mocked(assembleMasterFxGraph).mock.calls.map(([effects]) => effects.map(e => e.config.type));

describe('master effects aimed at channels', () => {
  beforeEach(() => vi.mocked(assembleMasterFxGraph).mockClear());

  it('keeps a channel calibrated when a second effect targets it', async () => {
    const engine = fakeEngine();
    await new ChannelRoutedEffectsManager({} as unknown as Tone.Gain).rebuild(new Map(), engine as never,
      new Map([[0, [fx('n', 'Neural'), fx('s', 'SpringReverb')]]]));
    expect(engine.addIsolation).toHaveBeenCalledTimes(1);
    expect(graphCalls()).toEqual([['Neural', 'SpringReverb']]);
  });

  it('gives each channel its own calibrated graph', async () => {
    const engine = fakeEngine();
    await new ChannelRoutedEffectsManager({} as unknown as Tone.Gain).rebuild(new Map(), engine as never,
      new Map([[0, [fx('n', 'Neural')]], [1, [fx('s', 'SpringReverb')]]]));
    expect(engine.addIsolation).toHaveBeenCalledTimes(2);
    expect(graphCalls()).toEqual([['Neural'], ['SpringReverb']]);
  });

  it('runs three effects on one channel through one graph', async () => {
    const engine = fakeEngine();
    await new ChannelRoutedEffectsManager({} as unknown as Tone.Gain).rebuild(new Map(), engine as never,
      new Map([[0, [fx('n', 'Neural'), fx('s', 'SpringReverb'), fx('d', 'Driva')]]]));
    expect(engine.addIsolation).toHaveBeenCalledTimes(1);
    expect(graphCalls()).toEqual([['Neural', 'SpringReverb', 'Driva']]);
  });
});
