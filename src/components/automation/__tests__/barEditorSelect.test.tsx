/**
 * Select, point drag and Smooth on the bars of the curve editor (owner 2026-12-29). The editor stands on the real stores.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AutomationBarEditor } from '../AutomationCurve';
import { useAutomationStore } from '@stores/useAutomationStore';
import { useHistoryStore } from '@stores/useHistoryStore';
import type { AutomationCurve } from '@typedefs/automation';

const lane = { id: 'c', patternId: 'p', channelIndex: 0, parameter: 'channel.volume', mode: 'curve', interpolation: 'linear', enabled: true,
  points: [{ row: 0, value: 0.1 }, { row: 8, value: 0.8 }, { row: 14, value: 0.4 }] } as unknown as AutomationCurve;
const now = () => useAutomationStore.getState().curves[0];
const Editor = () => {
  const curve = useAutomationStore((s) => s.curves[0]);
  return <AutomationBarEditor curve={curve} parameter={curve.parameter} patternLength={32} onChange={(c) => useAutomationStore.getState().updateCurve('c', c)} />;
};
// Rows of 14 px; the bars run from 37 px over 100 px.
const box = { left: 0, top: 0, width: 138, height: 448, right: 138, bottom: 448, x: 0, y: 0, toJSON: () => ({}) };
const at = (row: number, value: number) => ({ clientX: 37 + 100 * value, clientY: row * 14 + 7, button: 0 });
const area = () => document.querySelector<HTMLElement>('[data-bar-editor]')!;
const drag = (from: [number, number], to: [number, number], more = {}) => {
  fireEvent.pointerDown(area(), { ...at(...from), ...more });
  fireEvent.pointerMove(document, at(...to));
  fireEvent.pointerUp(document, at(...to));
};
const picked = () => [...document.querySelectorAll('[data-lane-point][data-selected]')].map((e) => Number(e.getAttribute('data-lane-point')));
const rounded = () => now().points.map((p) => [p.row, Math.round(p.value * 100) / 100]);

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(box as DOMRect);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(138);
  act(() => { useAutomationStore.setState({ curves: [structuredClone(lane)] }); });
  render(<Editor />);
  fireEvent.click(screen.getByText('Select'));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('Select on the bars', () => {
  it('a drag over rows selects their points and writes nothing', () => {
    const before = useAutomationStore.getState().curves;
    drag([7, 0.95], [15, 0.95]);
    expect(picked()).toEqual([8, 14]);
    expect(useAutomationStore.getState().curves).toBe(before);
  });

  it('dragging one selected point moves all of them, in one undo step', () => {
    const push = vi.spyOn(useHistoryStore.getState(), 'pushCurvesAction');
    push.mockClear();
    drag([7, 0.95], [15, 0.95]);
    drag([8, 0.8], [10, 0.9]);
    expect(rounded()).toEqual([[0, 0.1], [10, 0.9], [16, 0.5]]);
    expect(picked()).toEqual([10, 16]);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('a press on a point without moving changes nothing; Shift adds and takes away', () => {
    fireEvent.pointerDown(area(), at(8, 0.8));
    fireEvent.pointerUp(document, at(8, 0.8));
    fireEvent.pointerDown(area(), { ...at(14, 0.4), shiftKey: true });
    fireEvent.pointerUp(document, at(14, 0.4));
    expect(picked()).toEqual([8, 14]);
    fireEvent.pointerDown(area(), { ...at(8, 0.8), shiftKey: true });
    fireEvent.pointerUp(document, at(8, 0.8));
    expect(picked()).toEqual([14]);
    expect(rounded()).toEqual([[0, 0.1], [8, 0.8], [14, 0.4]]);
  });

  it('Delete removes the selected points and does not reach the pattern', () => {
    const outside = vi.fn();
    window.addEventListener('keydown', outside);
    drag([7, 0.95], [15, 0.95]);
    fireEvent.keyDown(area(), { key: 'Delete' });
    window.removeEventListener('keydown', outside);
    expect(rounded()).toEqual([[0, 0.1]]);
    expect(outside).not.toHaveBeenCalled();
  });
});

describe('Smooth on the bars', () => {
  it('stores a Bezier lane whose handles follow a moved point, and Linear takes them away', () => {
    fireEvent.click(screen.getByText('Smooth'));
    expect(now().mode).toBe('bezier');
    const bend = now().points[0].handleOut;
    expect(bend).toBeTruthy();
    drag([8, 0.8], [6, 0.8]);
    expect(now().points[1].row).toBe(6);
    expect(now().points[0].handleOut!.row).toBeCloseTo(2);
    fireEvent.click(screen.getByText('Linear'));
    expect(now().mode).toBe('curve');
    expect(now().points.some((p) => p.handleIn || p.handleOut)).toBe(false);
  });
});

describe('Handles on the bars', () => {
  const handles = () => [...document.querySelectorAll('[data-lane-handle]')].map((e) => e.getAttribute('data-lane-handle'));
  const press = (row: number, value: number) => { fireEvent.pointerDown(area(), at(row, value)); fireEvent.pointerUp(document, at(row, value)); };

  it('show on one selected point of a smooth lane, and bend the curve in one undo step', () => {
    press(8, 0.8);
    expect(handles()).toEqual([]);
    fireEvent.click(screen.getByText('Smooth'));
    expect(handles()).toEqual(['in', 'out']);
    const push = vi.spyOn(useHistoryStore.getState(), 'pushCurvesAction');
    push.mockClear();
    drag([10, 0.8], [11, 0.5]);
    const point = now().points[1];
    expect([point.row, point.value]).toEqual([8, 0.8]);
    expect(point.handleOut!.row).toBeCloseTo(3);
    expect(point.handleOut!.value).toBeCloseTo(-0.3);
    expect(point.handleIn!.value).toBeGreaterThan(0);
    expect(push).toHaveBeenCalledTimes(1);
    expect(picked()).toEqual([8]);
  });

  it('move apart on a corner', () => {
    press(8, 0.8);
    fireEvent.click(screen.getByText('Smooth'));
    const before = now().points[1].handleIn;
    fireEvent.click(screen.getByText('Corner'));
    drag([10, 0.8], [11, 0.5]);
    expect(now().points[1].handleIn).toEqual(before);
    expect(now().points[1].handleOut!.value).toBeCloseTo(-0.3);
  });
});
