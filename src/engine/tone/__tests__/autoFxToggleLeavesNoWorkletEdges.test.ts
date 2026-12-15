/**
 * AUTO-FX-SILENCE (owner, 2026-12-10): toggling Auto FX many times ends in
 * silence. Live probe: after 8 toggles each slot output of the 49-output
 * worklet fed 9 GainNodes; teardown disconnected each outputGain's downstream
 * side but never the worklet -> outputGain edge it made. Every edge a rebuild
 * connects, the teardown must disconnect.
 */
import { describe, it, expect, vi } from 'vitest';
import type * as Tone from 'tone';

vi.mock('../../factories/EffectFactory', () => ({
  createEffect: vi.fn(async () => ({ input: {}, output: {}, connect: vi.fn(), disconnect: vi.fn(), dispose: vi.fn() })),
}));
vi.mock('../connectAudio', () => ({ connectAudio: vi.fn() }));
vi.mock('../masterFxGraph', () => ({
  assembleMasterFxGraph: vi.fn(() => ({ input: {}, output: {}, chain: [], bassLocked: [], owned: [] })),
}));

import { ChannelRoutedEffectsManager } from '../ChannelRoutedEffects';

const fx = (id: string, type: string) => ({ id, category: 'wasm', type, enabled: true, wet: 100, parameters: {} }) as never;

describe('Auto FX toggle', () => {
  it('leaves no worklet output wired to a torn-down slot gain', async () => {
    const live = new Map<string, number>(); // "output" -> open edges
    const key = (o: number) => String(o);
    const worklet = {
      connect: vi.fn((_g: unknown, o: number) => { live.set(key(o), (live.get(key(o)) ?? 0) + 1); }),
      disconnect: vi.fn((_g: unknown, o: number) => { live.set(key(o), (live.get(key(o)) ?? 0) - 1); }),
      port: { postMessage: vi.fn() },
    };
    const engine = {
      isAvailable: () => true,
      maxIsolationSlots: () => 16,
      getWorkletNode: () => worklet,
      getAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }) }),
      addIsolation: vi.fn(), removeIsolation: vi.fn(),
    };
    const mgr = new ChannelRoutedEffectsManager({} as unknown as Tone.Gain);
    const on = new Map([[0, [fx('eq', 'EQ8Band')]], [1, [fx('c', 'Compressor')]], [2, [fx('x', 'Exciter')]]]);
    for (let i = 0; i < 8; i++) {
      await mgr.rebuild(new Map(), engine as never, on);
      await mgr.rebuild(new Map(), engine as never, new Map());
    }
    await mgr.rebuild(new Map(), engine as never, on);
    expect(Object.fromEntries(live)).toEqual({ '1': 1, '2': 1, '3': 1 });
  });
});
