/**
 * Regression: holding the mouse on a dub lane while playback scrolls must
 * write every row that passes under the pointer, and a fast move must write
 * every row it sweeps (owner report 2026-12-06: points left unchanged).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type React from 'react';
import { renderHook, act } from '@testing-library/react';
import { useAutomationStore } from '@stores';
import type { AutomationCurve } from '@typedefs/automation';
import { useLaneEditing } from '../useLaneEditing';

const ROW_H = 10;
const LEN = 64;
let top = 0;
let frames: FrameRequestCallback[] = [];
const written = new Map<number, number>();

function setup() {
  const el = document.createElement('div');
  el.getBoundingClientRect = () => ({ top, left: 0, width: 50, height: LEN * ROW_H, right: 50, bottom: top + LEN * ROW_H, x: 0, y: top, toJSON: () => ({}) });
  const containerRef = { current: el };
  return renderHook(() => useLaneEditing({ containerRef, rowHeight: ROW_H, patternLength: LEN }));
}
const down = (x: number, y: number) =>
  ({ button: 0, clientX: x, clientY: y, preventDefault() {}, stopPropagation() {} }) as unknown as React.PointerEvent;
const curve = { id: 'c1' } as AutomationCurve;
const runFrame = () => act(() => { const f = frames; frames = []; f.forEach((cb) => cb(0)); });

beforeEach(() => {
  top = 0; frames = []; written.clear();
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  useAutomationStore.setState({ addPoint: (_id: string, row: number, value: number) => { written.set(row, value); } });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('useLaneEditing drag', () => {
  it('writes every row that scrolls under a held, still pointer', () => {
    const { result, unmount } = setup();
    act(() => result.current.beginDraw(down(1, 5), curve, 0, 0, 50)); // row 0, value 0
    for (let i = 1; i <= 12; i++) { top -= ROW_H * 0.5; runFrame(); } // playback scrolls 6 rows
    for (let r = 0; r <= 6; r++) expect(written.get(r), `row ${r}`).toBe(0);
    expect(written.size).toBe(7);
    unmount();
  });

  it('writes every row a fast pointer move sweeps, interpolated', () => {
    const { result, unmount } = setup();
    act(() => result.current.beginDraw(down(49, 5), curve, 0, 0, 50)); // row 0, value 1
    act(() => { document.dispatchEvent(new PointerEvent('pointermove', { clientX: 1, clientY: 85 })); }); // row 8, value 0
    for (let r = 0; r <= 8; r++) expect(written.has(r), `row ${r}`).toBe(true);
    expect(written.get(4)).toBeCloseTo(0.5);
    expect(written.get(8)).toBe(0);
    unmount();
  });
});
