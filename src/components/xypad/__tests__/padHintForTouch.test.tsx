/**
 * The Effect pad's hint said "Hold § and move the pointer. Escape ends it" on a phone, which has no key to hold,
 * no pointer and no Escape. A touch screen is told what works there: the Touch pad button and the Hold button.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('@/engine/xypad/padSession', () => ({ startPadSession: () => {}, pressBank: () => {}, clearBank: () => {} }));
vi.mock('@hooks/useChannelIsolation', () => ({ useChannelIsolation: () => ({ usable: false, reason: null }) }));
const size = vi.hoisted(() => ({ isPhone: false, isCoarsePointer: false }));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size, useResponsive: () => size }));

import { XyPadBar } from '../XyPadBar';
import { DEFAULT_PAD_KEY, DEFAULT_PAD_SETS, DEFAULT_PAD_SLOTS, DEFAULT_PAD_SPACE, useXyPadStore } from '@stores/useXyPadStore';

beforeEach(() => useXyPadStore.setState({
  open: true, hold: false, touch: null, pressed: false, layer: false, error: null, target: 'master',
  padKey: DEFAULT_PAD_KEY, slots: DEFAULT_PAD_SLOTS, sets: DEFAULT_PAD_SETS, space: DEFAULT_PAD_SPACE,
}));
afterEach(() => { cleanup(); size.isPhone = false; size.isCoarsePointer = false; });

const hint = () => screen.getByTestId('pad-hint');

describe("the Effect pad's hint", () => {
  it('names the key, the pointer and Escape with a mouse and keyboard', () => {
    render(<XyPadBar />);
    expect(hint().textContent).toBe(`Hold ${DEFAULT_PAD_KEY} and move the pointer. Escape ends it, Hold included. Limiter after slot 4.`);
    expect(hint().className).toContain('truncate');
  });

  it.each([['a phone', { isPhone: true, isCoarsePointer: true }], ['a tablet', { isPhone: false, isCoarsePointer: true }]])('names the Touch pad and Hold buttons on %s, and no key', (_, flags) => {
    Object.assign(size, flags);
    render(<XyPadBar />);
    expect(hint().textContent).toBe('Tap Touch pad and move a finger on it. Hold keeps the effect on after you let go. Limiter after slot 4.');
    expect(hint().textContent).not.toContain(DEFAULT_PAD_KEY);
    expect(hint().textContent).not.toMatch(/Escape|pointer/);
    // Both buttons it names are there
    expect(screen.getByRole('button', { name: 'Touch pad' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Hold' }).length).toBeGreaterThan(0);
    // The line is read whole: its own row, not cut off
    expect(hint().className.split(' ')).toContain('basis-full');
    expect(hint().className).not.toContain('truncate');
  });
});
