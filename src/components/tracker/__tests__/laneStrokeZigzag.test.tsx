/**
 * Regression: sweeping a held pointer over a lane that already holds a recorded
 * ride drew a zigzag (owner report 2026-12-06). The ride's points sit between
 * rows; the stroke wrote only whole rows, so every stale in-between point
 * survived beside a new one. Uses the real automation store.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type React from 'react';
import { renderHook, act } from '@testing-library/react';
import { useAutomationStore } from '@stores';
import type { AutomationCurve } from '@typedefs/automation';
import { useLaneEditing } from '../useLaneEditing';

const ROW_H = 10;
const LEN = 64;
const WIDTH = 50;

const curve: AutomationCurve = {
  id: 'zz', patternId: 'p', channelIndex: 0, parameter: 'dub.channelSend',
  mode: 'curve', interpolation: 'linear', enabled: true,
  // A recorded ride: full value half-way between every row.
  points: Array.from({ length: 16 }, (_, r) => ({ row: r + 0.5, value: 1 })),
};

const down = (x: number, y: number) =>
  ({ button: 0, clientX: x, clientY: y, preventDefault() {}, stopPropagation() {} }) as unknown as React.PointerEvent;
const move = (x: number, y: number) =>
  act(() => { document.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y })); });
/** clientX for a lane value (laneValueAt: (x - 1) / (width - 2)). */
const xFor = (v: number) => 1 + v * (WIDTH - 2);

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  useAutomationStore.setState({ curves: [structuredClone(curve)] });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('lane stroke over a recorded ride', () => {
  it('draws a rising sweep as a rising curve, not a zigzag with the old points', () => {
    const el = document.createElement('div');
    el.getBoundingClientRect = () => ({ top: 0, left: 0, width: WIDTH, height: LEN * ROW_H, right: WIDTH, bottom: LEN * ROW_H, x: 0, y: 0, toJSON: () => ({}) });
    const { result, unmount } = renderHook(() =>
      useLaneEditing({ containerRef: { current: el }, rowHeight: ROW_H, patternLength: LEN }));

    act(() => result.current.beginDraw(down(xFor(0), 5), curve, 0, 0, WIDTH));
    // Several moves per row, left to right, as a hand sweeps down the lane.
    for (let y = 7; y <= 155; y += 4) move(xFor(y / 160), y);
    act(() => { document.dispatchEvent(new PointerEvent('pointerup')); });

    const pts = useAutomationStore.getState().curves[0].points.filter((p) => p.row < 16);
    for (let i = 1; i < pts.length; i++) {
      expect(pts[i].value, `row ${pts[i].row} after row ${pts[i - 1].row}`).toBeGreaterThanOrEqual(pts[i - 1].value);
    }
    expect(pts.every((p) => Number.isInteger(p.row))).toBe(true);
    unmount();
  });
});
