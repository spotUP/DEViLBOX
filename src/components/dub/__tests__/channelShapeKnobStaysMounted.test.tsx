/**
 * DUB-DECK-PT-5 (owner 2026-12-18): "the knob itself gets removed when its
 * idle". An AutoDub channelShape hold switches a channel's shaping slot from
 * Off to an effect and back; ChannelShapeKnob returned null when Off, so the
 * knob under the channel sends mounted and unmounted and the deck moved. It
 * now stays mounted, hidden while Off. Limit: happy-dom does no layout, so the
 * proof is the same element staying in the tree, not a measured height.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { useMixerStore } from '@/stores/useMixerStore';
import { ChannelShapeKnob } from '../ChannelShapeSlot';

afterEach(cleanup);

describe('the channel shape knob keeps its place in the deck', () => {
  it('is the same mounted element through Off, a move hold and back to Off', () => {
    act(() => { useMixerStore.getState().setChannelDubShape(0, 'off'); });
    const { container } = render(<ChannelShapeKnob channel={0} disabled={false} />);
    const wrap = container.firstElementChild as HTMLElement;
    expect(wrap).not.toBeNull();
    expect(wrap.className).toBe('invisible');
    const knob = wrap.firstElementChild;
    expect(knob).not.toBeNull();

    act(() => { useMixerStore.getState().setChannelDubShape(0, 'lpf', undefined, { transient: true }); });
    expect(container.firstElementChild).toBe(wrap);
    expect(wrap.firstElementChild).toBe(knob);
    expect(wrap.className).not.toContain('invisible');

    act(() => { useMixerStore.getState().setChannelDubShape(0, 'off', undefined, { transient: true }); });
    expect(container.firstElementChild).toBe(wrap);
    expect(wrap.firstElementChild).toBe(knob);
    expect(wrap.className).toBe('invisible');
  });
});
