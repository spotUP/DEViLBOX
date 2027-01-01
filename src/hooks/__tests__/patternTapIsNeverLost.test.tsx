/** Owner on the iPhone, 1 January 2027: "Tapping columns on mobile to move the cursor there often fails". */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type React from 'react';
import { useMobilePatternGestures } from '../useMobilePatternGestures';

const at = (x: number, y: number) => ({ touches: [{ clientX: x, clientY: y }], changedTouches: [{ clientX: x, clientY: y }], preventDefault: () => undefined }) as unknown as React.TouchEvent;

describe('a tap on the pattern', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const setup = () => {
    const calls = { onTap: vi.fn(), onLongPress: vi.fn(), onScroll: vi.fn(), onHorizontalScroll: vi.fn() };
    return { ...calls, g: renderHook(() => useMobilePatternGestures(calls)).result };
  };

  it.each([80, 299, 320, 480])('of %i ms is a tap: nothing between a tap and a long press is dropped', (ms) => {
    const { g, onTap, onLongPress } = setup();
    act(() => { g.current.onTouchStart(at(100, 200)); vi.advanceTimersByTime(ms); g.current.onTouchEnd(at(102, 201)); });
    expect(onTap).toHaveBeenCalledExactlyOnceWith(100, 200);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it('held for half a second is the long press, and no tap after it', () => {
    const { g, onTap, onLongPress } = setup();
    act(() => { g.current.onTouchStart(at(100, 200)); vi.advanceTimersByTime(520); g.current.onTouchEnd(at(100, 200)); });
    expect(onLongPress).toHaveBeenCalledOnce();
    expect(onTap).not.toHaveBeenCalled();
  });

  it('that trembles does not scroll the grid away from under itself', () => {
    const { g, onTap, onScroll, onHorizontalScroll } = setup();
    act(() => { g.current.onTouchStart(at(100, 200)); g.current.onTouchMove(at(100, 207)); g.current.onTouchMove(at(106, 207)); g.current.onTouchEnd(at(104, 206)); });
    expect(onScroll).not.toHaveBeenCalled();
    expect(onHorizontalScroll).not.toHaveBeenCalled();
    expect(onTap).toHaveBeenCalledOnce();
  });

  it('a real drag scrolls by its whole way, the first pixels included', () => {
    const { g, onTap, onScroll } = setup();
    act(() => { g.current.onTouchStart(at(100, 200)); g.current.onTouchMove(at(100, 192)); g.current.onTouchMove(at(100, 180)); g.current.onTouchMove(at(100, 160)); g.current.onTouchEnd(at(100, 160)); });
    expect(onScroll.mock.calls.reduce((sum, [d]) => sum + d, 0)).toBe(40);
    expect(onTap).not.toHaveBeenCalled();
  });
});
