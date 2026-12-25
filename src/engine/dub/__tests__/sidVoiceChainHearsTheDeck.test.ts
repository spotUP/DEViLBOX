/**
 * SID per-voice dub chains hear the deck.
 *
 * With jsSID's per-voice taps, each voice's PerChannelDubFx is built by
 * DubBus.registerSidVoiceTaps, not by ChannelRoutedEffects. The deck's
 * shape slot, reverb and sweep reached only ChannelRoutedEffects' own map,
 * which is empty in SID mode, so every one of those controls moved nothing
 * (dub routing audit 2026-12-18). The manager now falls back to the bus's
 * SID chain and seeds it from the store when the taps are registered.
 */
import { describe, it, expect, vi } from 'vitest';
import { ChannelRoutedEffectsManager } from '@engine/tone/ChannelRoutedEffects';
import { useMixerStore } from '@stores/useMixerStore';
import type { PerChannelDubFx } from '@engine/dub/PerChannelDubFx';

function fakeFx() {
  return {
    setShape: vi.fn(), setReverbSend: vi.fn(), setSweepAmount: vi.fn(),
    setSweepRate: vi.fn(), setSweepDepth: vi.fn(), setSweepFeedback: vi.fn(),
  };
}

describe('SID per-voice dub chain', () => {
  it('receives the store shape, reverb and sweep through the manager', () => {
    const sidFx = fakeFx();
    const mgr = Object.create(ChannelRoutedEffectsManager.prototype) as ChannelRoutedEffectsManager;
    Object.assign(mgr, {
      perChannelFx: new Map(),
      shapeInserts: new Map(),
      stripMixShapes: new Map(),
      slots: [],
      dubBus: { getSidPerChannelFx: (v: number) => (v === 0 ? sidFx : null), getWholeMixFx: () => null, setWholeMixShape() {} },
    });

    const ch0 = useMixerStore.getState().channels[0];
    useMixerStore.setState((s) => {
      s.channels[0] = { ...ch0, dubShape: 'lpf', dubShapeValue: 500, dubReverbSend: 0.4, dubSweepAmount: 0.3 };
    });

    expect(mgr.getPerChannelFx(0)).toBe(sidFx);
    expect(mgr.getPerChannelFx(1)).toBeNull();

    mgr.seedPerChannelFx(0, sidFx as unknown as PerChannelDubFx);
    expect(sidFx.setReverbSend).toHaveBeenCalledWith(0.4);
    expect(sidFx.setSweepAmount).toHaveBeenCalledWith(0.3);
    expect(sidFx.setShape).toHaveBeenLastCalledWith('lpf', 500);

    useMixerStore.setState((s) => { s.channels[0].dubShapeValue = 1200; });
    mgr.applyChannelShape(0);
    expect(sidFx.setShape).toHaveBeenLastCalledWith('lpf', 1200);
  });
});
