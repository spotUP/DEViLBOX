/**
 * The open lane of a channel (look E): it lies over what is to its right, a drag is one undo step
 * whatever the tool, and opening and closing a curved lane leaves its data byte for byte.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, cleanup, act } from '@testing-library/react';
import { useAutomationStore } from '@stores';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { LANE_OPEN_W, LANE_STRIPE_W } from '@engine/renderer/laneRects';
import { LaneEditLayer, laneAtPointer, openLaneBox } from '../LaneEditLayer';

const ROW_H = 10;
const LEFT = 40;

beforeEach(() => {
  useAutomationStore.setState({ curves: [], channelLanes: new Map(), editingLane: null } as never);
  useHistoryStore.getState().clearHistory();
});
afterEach(cleanup);

function seed(parameter: string, points: [number, number][]) {
  const id = useAutomationStore.getState().addCurve('p1', 0, parameter);
  for (const [row, value] of points) useAutomationStore.getState().addPoint(id, row, value);
  return id;
}
const pointsOf = (id: string) => useAutomationStore.getState().curves.find((c) => c.id === id)!.points;

function open(parameter: string) {
  act(() => useAutomationStore.getState().setEditingLane({ channelIndex: 0, parameter }));
  const view = render(<LaneEditLayer patternId="p1" patternLength={16} rowHeight={ROW_H} channelIndex={0} parameter={parameter} left={LEFT} width={LANE_OPEN_W} />);
  const layer = view.container.querySelector('[data-lane-edit]') as HTMLDivElement;
  layer.getBoundingClientRect = () => ({ left: LEFT, top: 100, right: LEFT + LANE_OPEN_W, bottom: 260, width: LANE_OPEN_W, height: 160, x: LEFT, y: 100, toJSON: () => ({}) });
  return { ...view, layer };
}
// Value v lies at x = 1 + v * (width - 2) inside the lane.
const at = (row: number, value: number, more: object = {}) =>
  ({ button: 0, clientX: LEFT + 1 + value * (LANE_OPEN_W - 2), clientY: 100 + row * ROW_H + 2, ...more });
const drag = (layer: HTMLElement, from: ReturnType<typeof at>, steps: ReturnType<typeof at>[]) => {
  fireEvent.pointerDown(layer, from);
  for (const s of steps) act(() => { document.dispatchEvent(new MouseEvent('pointermove', s)); });
  act(() => { document.dispatchEvent(new MouseEvent('pointerup')); });
};

describe('the open lane', () => {
  it('is 24 px on its own stripe, whatever the channel width, so no channel changes width', () => {
    // Channel 120 px with three stripes: the second stripe starts 16 px from the right edge.
    expect(openLaneBox(120, 3, 1, 1)).toEqual({ left: 120 - 2 * LANE_STRIPE_W, width: LANE_OPEN_W });
    expect(openLaneBox(300, 3, 1, 1).width).toBe(LANE_OPEN_W);
    expect(openLaneBox(120, 3, 2, 2)).toEqual({ left: 120 - 2 * LANE_STRIPE_W, width: 2 * LANE_OPEN_W });
  });

  it('shows one bar per row and no line or handle over them', () => {
    seed('tb303.cutoff', [[0, 0], [8, 1]]);
    const { layer } = open('tb303.cutoff');
    expect(layer.style.width).toBe(`${LANE_OPEN_W}px`);
    expect(layer.querySelectorAll('[data-lane-bar]')).toHaveLength(16);
    expect(layer.querySelectorAll('[data-lane-handle], svg, path')).toHaveLength(0);
  });

  it('points at the stripe under the pointer, with the value of that row', () => {
    seed('tb303.cutoff', [[0, 0.25], [15, 0.25]]);
    seed('tb303.resonance', [[0, 0.5], [15, 0.5]]);
    // Channel 100 px wide: stripes at 84..92 and 92..100.
    expect(laneAtPointer('p1', 16, 0, 3, 83, 100)).toBeNull();
    expect(laneAtPointer('p1', 16, 0, 3, 85, 100)).toMatchObject({ parameter: 'tb303.cutoff', curve: true });
    expect(laneAtPointer('p1', 16, 0, 3, 85, 100)!.value).toBeCloseTo(0.25, 5);
    expect(laneAtPointer('p1', 16, 0, 3, 95, 100)!.parameter).toBe('tb303.resonance');
    expect(laneAtPointer('p2', 16, 0, 3, 95, 100)).toMatchObject({ parameter: 'tb303.resonance', curve: false, value: null });
  });

  it('closes on Escape and on a press outside it, not on a press inside', () => {
    seed('tb303.cutoff', [[0, 0], [8, 1]]);
    const { layer } = open('tb303.cutoff');
    fireEvent.pointerDown(layer, at(2, 0.5));
    act(() => { document.dispatchEvent(new MouseEvent('pointerup')); });
    expect(useAutomationStore.getState().editingLane).not.toBeNull();
    fireEvent.pointerDown(document.body);
    expect(useAutomationStore.getState().editingLane).toBeNull();
    open('tb303.cutoff');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(useAutomationStore.getState().editingLane).toBeNull();
  });

  it('leaves a curved lane byte for byte when it is opened and closed without a paint', () => {
    const id = seed('tb303.cutoff', [[0, 0.1], [5.5, 0.9], [12, 0.2]]);
    act(() => useAutomationStore.getState().updateCurve(id, { mode: 'bezier' } as never));
    const saved = JSON.stringify(useAutomationStore.getState().curves);
    open('tb303.cutoff');
    fireEvent.pointerDown(document.body);
    expect(useAutomationStore.getState().editingLane).toBeNull();
    expect(JSON.stringify(useAutomationStore.getState().curves)).toBe(saved);
    expect(useHistoryStore.getState().undoStack).toHaveLength(0);
  });
});

describe('one undo step per drag', () => {
  it('paint: sets the rows it crosses, and one undo brings all of them back', async () => {
    const id = seed('tb303.cutoff', [[0, 0], [15, 0]]);
    const before = pointsOf(id);
    const { layer } = open('tb303.cutoff');
    drag(layer, at(2, 0.5), [at(4, 0.5), at(7, 1)]);
    expect(pointsOf(id).filter((p) => p.row >= 2 && p.row <= 7)).toHaveLength(6);
    expect(pointsOf(id).find((p) => p.row === 7)!.value).toBeCloseTo(1, 5);
    expect(useHistoryStore.getState().undoStack).toHaveLength(1);
    useTrackerStore.getState().undoEdit();
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(pointsOf(id)).toEqual(before);
  });

  it('ramp (Shift): a point at each end and none between, one undo step', () => {
    const id = seed('tb303.cutoff', [[0, 0], [5, 0.3], [15, 0]]);
    const { layer } = open('tb303.cutoff');
    drag(layer, at(2, 0, { shiftKey: true }), [at(5, 0.5), at(10, 1)]);
    expect(pointsOf(id).map((p) => p.row)).toEqual([0, 2, 10, 15]);
    expect(pointsOf(id)[2].value).toBeCloseTo(1, 5);
    expect(useHistoryStore.getState().undoStack).toHaveLength(1);
  });

  it('erase (Alt): removes the points on its rows, one undo step', () => {
    const id = seed('tb303.cutoff', [[0, 0], [5, 0.3], [6, 0.4], [15, 0]]);
    const { layer } = open('tb303.cutoff');
    drag(layer, at(4, 0.5, { altKey: true }), [at(7, 0.5)]);
    expect(pointsOf(id).map((p) => p.row)).toEqual([0, 15]);
    expect(useHistoryStore.getState().undoStack).toHaveLength(1);
  });
});
