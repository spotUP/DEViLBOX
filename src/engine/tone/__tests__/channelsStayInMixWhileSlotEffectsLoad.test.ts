/**
 * Auto FX toggle crackles (owner, 2026-12-10): "i just get some crackles when
 * i turn auto master effect on and off it feels like it never kicks in".
 *
 * addIsolation takes a slot's channels out of the main mix at once. The slot
 * rebuild called it (and tore the old slots down) BEFORE awaiting each WASM
 * effect's creation, so every channel went silent until its slot was wired,
 * then cut back in. The old slots must play, and no channel may leave the
 * main mix, until every new slot's effects exist.
 */
import { describe, it, expect, vi } from 'vitest';
import type * as Tone from 'tone';

const pending: Array<() => void> = [];
vi.mock('../../factories/EffectFactory', () => ({
  createEffect: vi.fn(() => new Promise((resolve) => {
    pending.push(() => resolve({ input: {}, output: {}, connect: vi.fn(), disconnect: vi.fn(), dispose: vi.fn() }));
  })),
}));
vi.mock('../connectAudio', () => ({ connectAudio: vi.fn() }));
vi.mock('../masterFxGraph', () => ({
  assembleMasterFxGraph: vi.fn(() => ({ input: {}, output: {}, chain: [], bassLocked: [], owned: [] })),
}));

import { ChannelRoutedEffectsManager } from '../ChannelRoutedEffects';

const fx = (id: string, type: string) => ({ id, category: 'wasm', type, enabled: true, wet: 100, parameters: {} }) as never;
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('channel slot rebuild', () => {
  it('keeps channels in the main mix while their slot effects are still being created', async () => {
    const mgr = new ChannelRoutedEffectsManager({} as unknown as Tone.Gain);
    const worklet = { connect: vi.fn(), disconnect: vi.fn(), port: { postMessage: vi.fn() } };
    const engine = {
      isAvailable: () => true,
      maxIsolationSlots: () => 16,
      getWorkletNode: () => worklet,
      getAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }) }),
      addIsolation: vi.fn(), removeIsolation: vi.fn(),
    };

    // Auto FX on: two role chains (bass on ch1, pads on ch3+4).
    const bass = [fx('eq', 'EQ8Band'), fx('tape', 'TapeSaturation')];
    const pad = [fx('ch', 'Chorus'), fx('verb', 'MVerb')];
    const routed = new Map([[0, bass], [2, pad], [3, pad]]);
    const done = mgr.rebuild(new Map(), engine as never, routed);

    // Resolve effects one at a time; until the last exists no channel may leave the mix.
    for (let i = 0; i < 4; i++) {
      await flush();
      expect(engine.addIsolation).not.toHaveBeenCalled();
      pending.shift()!();
    }
    await done;
    expect(engine.addIsolation).toHaveBeenCalledTimes(2);
    expect(mgr.getSlotForChannel(0)).not.toBeNull();
    expect(mgr.getSlotForChannel(3)).not.toBeNull();

    // Another plan (the next song's roles): the old slots stay until the new effects exist.
    engine.addIsolation.mockClear();
    const next = mgr.rebuild(new Map(), engine as never, new Map([[1, [fx('comp', 'Compressor')]]]));
    await flush();
    expect(engine.removeIsolation).not.toHaveBeenCalled();
    expect(mgr.getSlotForChannel(0)).not.toBeNull();
    pending.shift()!();
    await next;
    expect(engine.removeIsolation).toHaveBeenCalled();
    expect(engine.addIsolation).toHaveBeenCalledWith(0, 0b10);
    expect(mgr.getSlotForChannel(0)).toBeNull();
  });

  it('NO DRUMS on an EQ3 (mask 0xd) leaves ch1, ch3, ch4 in the mix until the EQ3 slot is wired', async () => {
    const mgr = new ChannelRoutedEffectsManager({} as unknown as Tone.Gain);
    const worklet = { connect: vi.fn(), disconnect: vi.fn(), port: { postMessage: vi.fn() } };
    const order: string[] = [];
    const engine = {
      isAvailable: () => true,
      maxIsolationSlots: () => 16,
      getWorkletNode: () => ({ ...worklet, connect: vi.fn(() => { order.push('wire'); }) }),
      getAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }) }),
      addIsolation: vi.fn(() => { order.push('isolate'); }), removeIsolation: vi.fn(),
    };
    const eq3 = fx('eq3', 'EQ3');
    const done = mgr.rebuild(new Map(), engine as never, new Map([[0, [eq3]], [2, [eq3]], [3, [eq3]]]));
    await flush();
    expect(engine.addIsolation).not.toHaveBeenCalled(); // EQ3 still loading: nobody muted
    pending.shift()!();
    await done;
    expect(engine.addIsolation).toHaveBeenCalledWith(0, 0xd);
    expect(order).toEqual(['isolate', 'wire']); // same synchronous block, no await between
  });
});
