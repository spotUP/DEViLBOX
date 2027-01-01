/** A drag on the phone's pattern moves it by the whole way of the finger, however slowly, and a flick goes on the same way. */
import { act, renderHook } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import type React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useMobilePatternGestures } from '@/hooks/useMobilePatternGestures';
import { rowAfterDrag, takeWholeRows } from '../dragRows';

const ROW = 24;
const at = (x: number, y: number) => ({ touches: [{ clientX: x, clientY: y }], changedTouches: [{ clientX: x, clientY: y }], preventDefault: () => undefined }) as unknown as React.TouchEvent;

/** Drag in steps of (dx, dy) and return the rows passed and the sideways scrolls. */
function drag(dx: number, dy: number, steps: number) {
  let rest = 0;
  let rows = 0;
  const onHorizontalScroll = vi.fn();
  const onScroll = (d: number) => { const t = takeWholeRows(rest + d, ROW); rest = t.rest; rows += t.rows; };
  const { result } = renderHook(() => useMobilePatternGestures({ onScroll, onHorizontalScroll }));
  act(() => {
    result.current.onTouchStart(at(200, 400));
    for (let i = 1; i <= steps; i++) result.current.onTouchMove(at(200 + dx * i, 400 + dy * i));
  });
  return { rows, sideways: onHorizontalScroll.mock.calls.length };
}

describe('a drag on the phone pattern', () => {
  it.each([2, 3, 8, 24, 48])('of 240 px in steps of %i px is ten rows', (step) => {
    expect(drag(0, -step, 240 / step).rows).toBe(10);
    expect(drag(0, step, 240 / step).rows).toBe(-10);
  });

  it('that drifts sideways stays a vertical drag', () => {
    expect(drag(0.5, -2, 120)).toEqual({ rows: 10, sideways: 0 });
  });

  it('sideways stays sideways', () => {
    const d = drag(-4, -1, 60);
    expect(d.rows).toBe(0);
    expect(d.sideways).toBeGreaterThan(0);
  });

  it('past an end stops on the last or the first row', () => {
    expect(rowAfterDrag(60, 20, 64)).toBe(63);
    expect(rowAfterDrag(3, -20, 64)).toBe(0);
  });

  it('a flick goes on the way of the drag: finger up is forward', () => {
    const src = readFileSync('src/components/tracker/PatternEditorCanvas.tsx', 'utf8');
    expect(src).toMatch(/handleSwipeUp = useCallback\([\s\S]{0,200}?rowIndex, FLICK_ROWS,/);
    expect(src).toMatch(/handleSwipeDown = useCallback\([\s\S]{0,200}?rowIndex, -FLICK_ROWS,/);
  });
});
