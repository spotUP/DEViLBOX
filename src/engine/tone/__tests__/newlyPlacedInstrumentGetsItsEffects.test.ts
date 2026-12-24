/**
 * SAMPLER-FX-LIMITS (2026-12-23): an instrument typed on a channel with inserts stayed without its own effects until
 * something else rebuilt the slots, because the slots were planned from the patterns of the last rebuild.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ rebuild: vi.fn(async (..._args: unknown[]) => undefined) }));

vi.mock('../ChannelRoutedEffects', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ChannelRoutedEffects')>()),
  refreshChannelIsolation: async () => ({ engine: { getAudioContext: () => null }, reason: 'ok' }),
  getChannelRoutedEffectsManager: () => ({
    rebuild: h.rebuild, setStripRouter: () => undefined, teardown: () => undefined,
    getSlotForChannel: (ch: number) => (ch === 1 ? {} : null), // channel 1 has inserts
  }),
}));
vi.mock('../../factories/EffectFactory', async (orig) => ({ ...(await orig<object>()),
  createEffect: async () => ({ input: {}, output: {}, connect: vi.fn(), disconnect: vi.fn(), dispose: vi.fn() }) }));
vi.mock('../connectAudio', () => ({ connectAudio: vi.fn() }));
vi.mock('../masterFxGraph', () => ({ assembleMasterFxGraph: () => ({ input: {}, output: {}, chain: [], bassLocked: [], owned: [] }) }));
vi.mock('../../ToneEngine', () => ({ getToneEngine: () => ({ masterEffectsInput: null }) }));
vi.mock('../../replayer/hybridInstruments', async (orig) => ({ ...(await orig<object>()), enginePlaysInstrument: () => true }));

import { rebuildWasmEffectsNow, useMixerStore } from '@stores/useMixerStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import * as OpenMPTEditBridge from '../../libopenmpt/OpenMPTEditBridge';
import { ChannelRoutedEffectsManager, planInstrumentSlots, planIsolationSlots, type InstrumentEffectGroup } from '../ChannelRoutedEffects';

const fx = { id: 'echo', category: 'tonejs' as const, type: 'FeedbackDelay' as const, enabled: true, wet: 45, parameters: {} };
const settle = () => new Promise((r) => setTimeout(r, 300));
const type = (channel: number, instrument: number) => useTrackerStore.setState((s) => {
  s.patterns[0]!.channels[channel]!.rows[4]!.instrument = instrument;
});

describe('an instrument with effects placed on a channel with inserts', () => {
  beforeEach(async () => {
    const pattern = (id: string) => ({ id, name: id, length: 8, channels: [0, 1, 2].map((ch) => ({
      id: `${id}${ch}`, rows: Array.from({ length: 8 }, (_, r) => ({ note: r ? 0 : 49, instrument: ch === 0 && r === 0 ? 7 : 0, volume: 0, effTyp: 0, eff: 0 })) })) });
    useTrackerStore.setState({ patterns: [pattern('a')] } as never);
    useInstrumentStore.setState({ instruments: [{ id: 7, effects: [fx] }, { id: 8, effects: [] }] } as never);
    useMixerStore.setState((s) => { s.channels[1]!.insertEffects = [{ ...fx, id: 'insert' }]; });
    await rebuildWasmEffectsNow();
    await settle();
    h.rebuild.mockClear();
  });

  it('gets a slot that plays into that channel', async () => {
    type(1, 7);
    await settle();
    expect(h.rebuild).toHaveBeenCalledTimes(1);
    const [inserts, , routed, , groups] = h.rebuild.mock.calls[0] as unknown as
      [Parameters<typeof planIsolationSlots>[0], unknown, Parameters<typeof planIsolationSlots>[1], unknown, InstrumentEffectGroup[]];
    const slots = planInstrumentSlots(planIsolationSlots(inserts, routed), groups);
    expect(slots.some((s) => s.instruments?.ids.includes(7) && s.into?.channels.includes(1))).toBe(true);
  });

  it('rebuilds once per channel, and not for an instrument without effects or a channel without a slot', async () => {
    type(1, 8);
    type(2, 7);
    await settle();
    expect(h.rebuild).not.toHaveBeenCalled();
    type(1, 7);
    await settle();
    useTrackerStore.setState((s) => { s.patterns[0]!.channels[1]!.rows[6]!.instrument = 7; });
    await settle();
    expect(h.rebuild).toHaveBeenCalledTimes(1);
  });

  it('has its slot built from song bytes that hold the new cell', async () => {
    const order: string[] = [];
    const flush = vi.spyOn(OpenMPTEditBridge, 'flush').mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 20));
      order.push('edits delivered');
    });
    const engine = {
      isAvailable: () => true, maxIsolationSlots: () => 16, removeIsolation: vi.fn(),
      getWorkletNode: () => ({ connect: vi.fn(), disconnect: vi.fn(), port: { postMessage: vi.fn() } }),
      getAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }) }),
      addIsolation: () => { order.push('slot built'); },
    };
    await new ChannelRoutedEffectsManager({} as never).rebuild(new Map([[1, [fx as never]]]), engine as never);
    flush.mockRestore();
    expect(order).toEqual(['edits delivered', 'slot built']);
  });
});
