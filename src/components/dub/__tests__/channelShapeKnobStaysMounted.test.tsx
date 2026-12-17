/**
 * DUB-DECK-PT-5/6 (owner 2026-12-18): "the knob itself gets removed when its
 * idle", then "dont hide the fucking knobs. a knob is a knob. it never hides."
 * An AutoDub channelShape hold switches a channel's shaping slot from Off to an
 * effect and back. ChannelShapeKnob first returned null when Off (the deck
 * moved), then stayed mounted but hidden and disabled. It is now always the
 * same visible, usable knob; while Off it is the Amount the next effect starts
 * at. Limit: happy-dom does no layout, so the proof is the same element staying
 * in the tree, not a measured height.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, act, fireEvent } from '@testing-library/react';
import { useMixerStore } from '@/stores/useMixerStore';
import { CHANNEL_SHAPES } from '@/lib/dub/channelShape';
import { ChannelShapeKnob } from '../ChannelShapeSlot';

afterEach(cleanup);

function assertShown(el: Element): void {
  for (let n: Element | null = el; n; n = n.parentElement) {
    expect(n.getAttribute('aria-hidden')).not.toBe('true');
    expect(n.className.toString()).not.toMatch(/\b(invisible|hidden|opacity-0|pointer-events-none)\b/);
  }
}

describe('the channel shape knob is a knob', () => {
  it('is the same visible, enabled element through Off, a move hold and back to Off', () => {
    act(() => { useMixerStore.getState().setChannelDubShape(0, 'off', 0.5); });
    const { container } = render(<ChannelShapeKnob channel={0} disabled={false} />);
    const knob = container.firstElementChild as HTMLElement;
    expect(knob).not.toBeNull();
    assertShown(knob);
    expect(container.querySelector('[aria-disabled="true"], [disabled]')).toBeNull();

    act(() => { useMixerStore.getState().setChannelDubShape(0, 'lpf', undefined, { transient: true }); });
    expect(container.firstElementChild).toBe(knob);
    assertShown(knob);

    act(() => { useMixerStore.getState().setChannelDubShape(0, 'off', 0.5, { transient: true }); });
    expect(container.firstElementChild).toBe(knob);
    assertShown(knob);
    expect(container.querySelector('[aria-disabled="true"], [disabled]')).toBeNull();
  });

  it('turned while Off, stores the amount and the next effect starts at it', () => {
    act(() => { useMixerStore.getState().setChannelDubShape(0, 'off', 0.5); });
    const { container } = render(<ChannelShapeKnob channel={0} disabled={false} />);
    const slider = container.querySelector('[role="slider"]') ?? container.querySelector('[tabindex]');
    expect(slider).not.toBeNull();
    act(() => { fireEvent.keyDown(slider as Element, { key: 'ArrowUp' }); });
    const amount = useMixerStore.getState().channels[0].dubShapeValue;
    expect(useMixerStore.getState().channels[0].dubShape).toBe('off');
    expect(amount).toBeGreaterThan(0.5);

    act(() => { useMixerStore.getState().setChannelDubShape(0, 'hpf'); });
    const hpf = CHANNEL_SHAPES.hpf;
    const expected = hpf.min * Math.pow(hpf.max / hpf.min, amount);
    expect(useMixerStore.getState().channels[0].dubShapeValue).toBeCloseTo(expected, 3);

    // Set Off again: the effect's position is kept as the amount.
    act(() => { useMixerStore.getState().setChannelDubShape(0, 'off'); });
    expect(useMixerStore.getState().channels[0].dubShapeValue).toBeCloseTo(amount, 6);
  });
});
