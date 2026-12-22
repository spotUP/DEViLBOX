/** Touching a knob while recording draws a pattern lane; the whole pass is one undo step. Modes survive save and load. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useAutomationRecording } from '@hooks/useAutomationRecording';
import { isChannelAutomationParamActive, toggleChannelAutomationParam } from '@hooks/useChannelAutomationParams';
import { useAutomationStore, useTrackerStore } from '@stores';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useUIStore } from '@stores/useUIStore';
import { getManualOverrideManager } from '@engine/ManualOverrideManager';
import { PITCH_BEND_LANE } from '@/lib/automation/performanceLanes';
import { setLaneBlend } from '@/lib/automation/laneBlend';
import { SONG_LANE_PATTERN_ID, isBlended, type AutomationCurve } from '@typedefs/automation';

const auto = () => useAutomationStore.getState();
const touch = (parameter: string, value: number, row: number) => act(() => {
  useTransportStore.setState({ currentRow: row });
  getManualOverrideManager().setOverride(parameter, value, 1);
});

beforeEach(() => {
  auto().reset();
  useHistoryStore.getState().clearHistory();
  useTrackerStore.setState({
    patterns: [{ id: 'p', length: 64, channels: [{ instrumentId: 1, rows: [] }] }], currentPatternIndex: 0, patternOrder: [0],
  } as unknown as Partial<ReturnType<typeof useTrackerStore.getState>>);
  useTransportStore.setState({ isPlaying: true, currentRow: 0 });
  auto().setRecordMode(true);
});
afterEach(() => { cleanup(); auto().reset(); useTransportStore.setState({ isPlaying: false }); });

it('one pass over two parameters creates shown lanes and one undo step', async () => {
  renderHook(() => useAutomationRecording());
  touch('mixer.volume', 0.2, 0);
  touch('mixer.volume', 0.7, 8);
  touch(PITCH_BEND_LANE, 0.75, 9);
  expect(auto().curves.map((c) => [c.patternId, c.channelIndex, c.parameter, c.points.length]))
    .toEqual([['p', 0, 'mixer.volume', 2], ['p', 0, PITCH_BEND_LANE, 1]]);
  expect(isChannelAutomationParamActive(0, 'p', 'mixer.volume')).toBe(true);
  expect(useUIStore.getState().showAutomationLanes).toBe(true);
  const push = vi.spyOn(useHistoryStore.getState(), 'pushCurvesAction');
  act(() => useTransportStore.setState({ isPlaying: false }));
  expect(useHistoryStore.getState().undoStack).toHaveLength(1);
  push.mockRestore();
  act(() => { useTrackerStore.getState().undoEdit(); });
  await vi.waitFor(() => expect(auto().curves).toEqual([]));
});

it('turning the knob of an adding lane does not redraw the lane', () => {
  renderHook(() => useAutomationRecording());
  const id = auto().addCurve('p', 0, 'mixer.volume');
  auto().addPoint(id, 0, 0.5);
  auto().updateCurve(id, { blend: 'add' });
  touch('mixer.volume', 0.9, 4);
  expect(auto().curves[0].points).toEqual([expect.objectContaining({ row: 0, value: 0.5 })]);
});

it('mode and song lane survive save and load; an old song without them loads as replace', () => {
  toggleChannelAutomationParam(0, SONG_LANE_PATTERN_ID, 'mixer.pan');
  expect(auto().channelLanes.get(0)?.activeParameters ?? []).not.toContain('mixer.pan');
  setLaneBlend(auto().curves[0].id, 'add');
  expect(auto().curves[0]).toMatchObject({ patternId: SONG_LANE_PATTERN_ID, blend: 'add', points: [{ row: 0, value: 0.5 }] });
  const saved = JSON.parse(JSON.stringify(auto().curves)) as AutomationCurve[];
  auto().reset();
  auto().loadCurves(saved);
  expect(auto().curves).toEqual(saved);

  const { blend: _blend, ...old } = saved[0];
  auto().loadCurves([{ ...old, patternId: 'p' }]);
  expect(isBlended(auto().curves[0])).toBe(false);
});
