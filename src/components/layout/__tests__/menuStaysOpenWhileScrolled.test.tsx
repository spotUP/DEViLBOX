/** Owner 2026-12-28: "The hamburger menu closes a lot by misstake on mobile when i scroll it". */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';

vi.mock('@engine/ToneEngine', () => {
  const engine: unknown = new Proxy({}, { get: () => () => undefined });
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});
vi.mock('@components/midi/MIDIToolbarDropdown', () => ({ MIDIToolbarDropdown: () => null }));

import { MobileMenu } from '../MobileMenu';

afterEach(cleanup);

const at = (clientX: number, clientY: number) => ({ clientX, clientY });
/** One finger from the first point to the last; `scrolled`: how far the list went meanwhile. */
const drag = (from: [number, number], to: [number, number], scrolled = 0) => {
  const onOpenChange = vi.fn();
  render(<MobileMenu open onOpenChange={onOpenChange} />);
  const list = document.querySelector('[data-mobile-menu-list]') as HTMLElement;
  fireEvent.touchStart(list, { touches: [at(...from)] });
  list.scrollTop += scrolled;
  fireEvent.touchEnd(list, { touches: [], changedTouches: [at(...to)] });
  return onOpenChange;
};

it('stays open while the thumb scrolls in an arc to the right, up or down', () => {
  expect(drag([200, 600], [290, 200])).not.toHaveBeenCalled();
  cleanup();
  expect(drag([200, 200], [300, 600])).not.toHaveBeenCalled();
});

it('stays open after a short flick that scrolled the list, however far to the right it went', () => {
  expect(drag([200, 400], [300, 370], 30)).not.toHaveBeenCalled();
});

it('still closes on a swipe straight to the right, and not to the left', () => {
  expect(drag([100, 400], [200, 420])).toHaveBeenCalledWith(false);
  cleanup();
  expect(drag([200, 400], [100, 400])).not.toHaveBeenCalled();
});
