/**
 * Owner, 2026-12-05: "never seen the personas activate the different filters
 * for the channels, they always say off". The channelShape move borrowed the
 * slot behind the mixer store, so the strip control said Off while the audio
 * was filtered. The move now turns the slot through the strip's own store
 * action: the control leaves Off for the move, follows the sweep, and comes
 * back when the last hold lets go.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useMixerStore } from '@/stores/useMixerStore';
import { channelShape } from '../channelShape';
import { channelShapeEffectIndex, channelShapeNormFromValue } from '@/lib/dub/channelShape';
import type { DubMoveContext } from '../_types';

const slot = (ch: number) => {
  const c = useMixerStore.getState().channels[ch];
  return [c.dubShape, c.dubShapeValue] as const;
};
const fire = (ch: number, effect: 'hpf' | 'lpf', hz: number) =>
  channelShape.execute({ bus: {} as DubMoveContext['bus'], bpm: 120, source: 'live', channelId: ch, params: { effect: channelShapeEffectIndex(effect), amount: channelShapeNormFromValue(effect, hz) } } satisfies DubMoveContext)!;

describe('a channel filter move shows on the strip control', () => {
  beforeEach(() => {
    useMixerStore.getState().setChannelDubShape(0, 'off', 0);
    useMixerStore.getState().setChannelDubShape(1, 'hpf', 300);
  });

  it('leaves Off during the sweep, follows it, and returns to Off', () => {
    const h = fire(0, 'lpf', 1000);
    expect(slot(0)[0]).toBe('lpf');
    h.update?.({ amount: channelShapeNormFromValue('lpf', 300) });
    expect(slot(0)[1]).toBeLessThan(400);
    h.dispose();
    expect(slot(0)).toEqual(['off', 0]);
  });

  it('nested holds release in any order and hand back the user\'s slot', () => {
    const a = fire(1, 'lpf', 1000);
    const b = fire(1, 'hpf', 2000);
    expect(slot(1)[0]).toBe('hpf');
    a.dispose();
    expect(slot(1)[0], 'the inner hold lost the slot').toBe('hpf');
    b.dispose();
    expect(slot(1)).toEqual(['hpf', 300]);
  });

  it('a user who turns the slot mid-move keeps it', () => {
    const h = fire(0, 'hpf', 500);
    useMixerStore.getState().setChannelDubShape(0, 'saturation', 0.4);
    h.dispose();
    expect(slot(0)[0]).toBe('saturation');
  });
});
