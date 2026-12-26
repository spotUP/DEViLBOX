/**
 * The organ editor named the switch positions in another order than the engine: STOP turned the Leslie slow, SOFT made
 * the percussion normal. The bridge has 0=slow, 1=stop, 2=fast and 0=soft, 1=normal.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SetBfreeControls } from '@components/instruments/controls/SetBfreeControls';
import { DEFAULT_SETBFREE } from '../SetBfreeSynth';

afterEach(cleanup);

describe('organ editor switches', () => {
  it.each([
    ['STOP', { leslieSpeed: 1 }],
    ['SOFT', { percVolume: 0 }],
    ['NORMAL', { percVolume: 1 }],
  ])('%s sends the value the engine has for it', (label, expected) => {
    const onChange = vi.fn();
    render(<SetBfreeControls config={DEFAULT_SETBFREE} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining(expected));
  });

  it('shows the pedal drawbars without a click, pulled out on a new organ', () => {
    render(<SetBfreeControls config={DEFAULT_SETBFREE} onChange={vi.fn()} />);
    const bank = screen.getByRole('heading', { name: 'Pedals' }).parentElement!;
    // 16 foot at 8, 8 foot at 4
    expect(bank.textContent).toBe("Pedals816'05⅓'48'04'02⅔'02'01⅗'01⅓'01'");
  });
});
