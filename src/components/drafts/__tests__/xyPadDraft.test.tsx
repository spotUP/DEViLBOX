/** The X/Y effect pad draft: the pad key really turns the window into the pad, and it can never stay stuck on. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import XyPadDraft from '../XyPadDraft';
import { PAD_KEY, padGrid, slotReadout, type PadSlot } from '../xyPadDraftState';

afterEach(cleanup);

const key = { key: PAD_KEY, code: 'Backquote' };
const status = () => screen.getByTestId('pad-status').textContent;
const layer = () => screen.queryByTestId('pad-layer');

describe('X/Y effect pad draft', () => {
  it('reads a slot at a pad position, with direction and beat divisions', () => {
    const filter: PadSlot = { effect: 'lowPass', on: true, depth: 70, axes: 'normal' };
    expect(slotReadout(filter, 0.25, 1)).toBe('Cutoff 25%, Resonance 100%');
    expect(slotReadout({ ...filter, axes: 'flipX' }, 0.25, 1)).toBe('Cutoff 75%, Resonance 100%');
    expect(slotReadout({ ...filter, axes: 'swap' }, 0.25, 1)).toBe('Cutoff 100%, Resonance 25%');
    const stutter: PadSlot = { effect: 'stutter', on: true, depth: 100, axes: 'normal' };
    expect(slotReadout(stutter, 0, 0.5)).toBe('Slice length 1/32, Pitch drop 50%');
    expect(slotReadout(stutter, 1, 0.5)).toBe('Slice length 1 bar, Pitch drop 50%');
    expect(padGrid([filter, stutter])).toEqual({ x: true, y: false });
    expect(padGrid([filter, { ...stutter, axes: 'swap' }, { ...stutter, on: false }])).toEqual({ x: false, y: true });
  });

  it('holding the key turns the pad on and letting go returns to dry', () => {
    render(<XyPadDraft />);
    expect(layer()).toBeNull();
    expect(status()).toBe('Dry');
    fireEvent.keyDown(window, key);
    fireEvent.keyDown(window, { ...key, repeat: true });
    expect(layer()).not.toBeNull();
    expect(status()).toBe('Playing');
    fireEvent.pointerMove(layer()!, { clientX: 10, clientY: 10 });
    expect(layer()!.textContent).toContain('Low pass filter: Cutoff');
    fireEvent.keyUp(window, key);
    expect(layer()).toBeNull();
    expect(status()).toBe('Dry');
  });

  it('losing window focus ends the effect', () => {
    render(<XyPadDraft />);
    fireEvent.keyDown(window, key);
    expect(status()).toBe('Playing');
    fireEvent.blur(window);
    expect(layer()).toBeNull();
    expect(status()).toBe('Dry');
  });

  it('Hold keeps the effect after the key is let go, until Hold is switched off', () => {
    render(<XyPadDraft />);
    fireEvent.keyDown(window, key);
    fireEvent.pointerDown(layer()!); // click while the key is down switches Hold
    fireEvent.keyUp(window, key);
    expect(layer()).toBeNull();
    expect(status()).toBe('Held');
    fireEvent.click(screen.getByRole('button', { name: 'Hold' }));
    expect(status()).toBe('Dry');
  });

  it('keeps every slot control when nothing is switched on, in all three layouts', () => {
    const { container } = render(<XyPadDraft />);
    for (const name of ['Slot 1 on', 'Slot 2 on']) fireEvent.click(screen.getByLabelText(name));
    expect(status()).toBe('Nothing switched on');
    for (const tab of ['A. Bottom bar', 'B. Side rail', 'C. Floating palette']) {
      fireEvent.click(screen.getByRole('tab', { name: tab }));
      expect(container.querySelectorAll('[data-slot]').length).toBe(4);
      expect(screen.getAllByText('Depth').length).toBe(4);
      expect(screen.getAllByLabelText(/^Move slot/).length).toBe(4);
    }
  });

  it('moves a slot with the arrow keys', () => {
    const { container } = render(<XyPadDraft />);
    const names = () => [...container.querySelectorAll('[data-slot]')].map((el) => el.textContent ?? '');
    expect(names()[0]).toContain('Low pass filter');
    fireEvent.keyDown(screen.getByLabelText('Move slot 1'), { key: 'ArrowRight' });
    expect(names()[1]).toContain('Low pass filter');
    expect(names()[0]).toContain('Stutter');
  });
});
