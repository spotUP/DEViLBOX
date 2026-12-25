import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useDubStore } from '@/stores/useDubStore';

/**
 * AutoDub's performance is recorded while REC is armed (owner 2026-12-06:
 * "we dont record everything the dub personas do into the patterns").
 *
 * It used to be skipped because a curve point written at the playing row was
 * fired again by AutomationPlayer on the same pass (jennipha.ahx, 2026-09-22).
 * AutomationPlayer and DubLanePlayer now stand down while AutoDub is enabled,
 * so the curve only replays once AutoDub is off. Cells have no such guard, so
 * an AI fire is written to the curve only, never as a Zxx cell.
 */

const addPoint = vi.fn();
const setCell = vi.fn();
let fireSubscriber: ((ev: Record<string, unknown>) => void) | null = null;

vi.mock('../DubRouter', () => ({
  subscribeDubRouter: (fn: (ev: Record<string, unknown>) => void) => {
    fireSubscriber = fn;
    return () => { fireSubscriber = null; };
  },
  subscribeDubRelease: () => () => {},
}));

vi.mock('@/stores/useTrackerStore', () => ({
  useTrackerStore: {
    getState: () => ({
      currentPatternIndex: 0,
      patterns: [{
        id: 'p0',
        length: 64,
        channels: [{ name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'd' }],
      }],
      setCell,
    }),
  },
}));

vi.mock('@/stores/useAutomationStore', () => ({
  useAutomationStore: {
    getState: () => ({ addPoint, curves: [], addCurve: () => 'curve-1', getCurvesForPattern: () => [], updateCurve: () => {} }),
  },
}));

vi.mock('@/stores/useUIStore', () => ({
  useUIStore: { getState: () => ({ showAutomationLanes: true, toggleAutomationLanes: () => {} }), subscribe: () => () => {} },
}));

import { startDubRecorder } from '../DubRecorder';

function fireEvent(origin: string): Record<string, unknown> {
  return {
    invocationId: 'i1',
    moveId: 'echoThrow',
    channelId: 0,
    params: {},
    row: 8,
    timeSec: 1,
    source: 'live',
    origin,
    isHold: true,
  };
}

beforeEach(() => {
  addPoint.mockClear();
  setCell.mockClear();
  // This file is about WHOSE fires are captured (the user's, not AutoDub's),
  // so the deck has to be armed — the arm gate itself is tested in
  // DubRecorder.test.ts.
  useDubStore.setState({ armed: true });
  vi.useFakeTimers();
});

describe('what the recorder captures', () => {
  it('records a move AutoDub fired, as a curve and never a cell', () => {
    startDubRecorder();
    fireSubscriber?.({ ...fireEvent('ai'), moveId: 'dubStab', isHold: false });
    vi.runAllTimers();
    expect(setCell).not.toHaveBeenCalled();
    // trigger: a 0 -> 1 -> 0 spike at the fire row, which AutomationPlayer
    // replays through the same router dispatch once AutoDub is off.
    expect(addPoint).toHaveBeenCalledWith('curve-1', 8, 1);
    expect(addPoint).toHaveBeenCalledWith('curve-1', 8.05, 0);
  });

  it('records nothing AutoDub fired while REC is off', () => {
    useDubStore.setState({ armed: false });
    startDubRecorder();
    fireSubscriber?.(fireEvent('ai'));
    vi.runAllTimers();
    expect(addPoint).not.toHaveBeenCalled();
    expect(setCell).not.toHaveBeenCalled();
  });

  it('still ignores a lane replay, as it always did', () => {
    startDubRecorder();
    fireSubscriber?.({ ...fireEvent('lane'), source: 'lane' });
    vi.runAllTimers();
    expect(addPoint).not.toHaveBeenCalled();
  });

  it('still captures what the USER played, which is the point of it', () => {
    startDubRecorder();
    fireSubscriber?.(fireEvent('user'));
    vi.runAllTimers();
    // Either output path is acceptable here — the assertion is that a human
    // gesture is not silently dropped along with the machine's.
    expect(addPoint.mock.calls.length + setCell.mock.calls.length).toBeGreaterThan(0);
  });
});
