/** The hand on the X/Y pad, recorded to lanes, plays back as the same pad events, and never leaves the pad down. */
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useAutomationRecording } from '@hooks/useAutomationRecording';
import { getAutomatableParamsForChannel, toggleChannelAutomationParam } from '@hooks/useChannelAutomationParams';
import { useAutomationStore, useTrackerStore } from '@stores';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useTransportStore } from '@stores/useTransportStore';
import { DEFAULT_PAD_SLOTS, DEFAULT_PAD_SPACE, useXyPadStore } from '@/stores/useXyPadStore';
import { startPadSession } from '@/engine/xypad/padSession';
import { hasPadLanes, readPadSetup } from '@/lib/automation/padLanes';
import { savedSongToApply } from '@/lib/song/savedSong';
import { playPadLanes, releasePadLanes } from '../padLanePlayback';

const heard = vi.hoisted(() => [] as string[]);
vi.mock('@/engine/xypad/XyPadEngine', () => ({
  XyPadEngine: class {
    engaged = false;
    setSpace() {} setBpm() {} dispose() {}
    async setSlots() {}
    down(x: number, y: number) { this.engaged = true; heard.push(`down ${x} ${y}`); }
    move(x: number, y: number) { heard.push(`move ${x} ${y}`); }
    release() { if (this.engaged) heard.push('up'); this.engaged = false; }
  },
}));

const auto = () => useAutomationStore.getState();
const pad = () => useXyPadStore.getState();
const settle = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });
const row = (currentRow: number) => act(() => useTransportStore.setState({ currentRow }));
const hand = (x: number, y: number) => act(() => pad().touchAt(x, y));
const letGo = () => act(() => pad().letGo());
const play = (from: number, to: number, pattern = 'p') => act(() => { for (let r = from; r <= to; r++) playPadLanes(pattern, r, undefined, 0); });
const lane = (parameter: string, channel = -1) =>
  auto().curves.find((c) => c.parameter === parameter && c.channelIndex === channel && c.patternId === 'p')?.points.map((p) => [p.row, p.value]);
/** What was heard, a repeated position counted once. */
const events = () => {
  const out: string[] = [];
  for (const e of heard.splice(0)) if (e.split(' ').slice(1).join() !== out.at(-1)?.split(' ').slice(1).join() || e === 'up') out.push(e);
  return out;
};

/** Down on row 4, a move on 6, up on 8. */
function recordGesture(target = 'master'): void {
  act(() => { pad().setTarget(target); auto().setRecordMode(true); });
  row(4); hand(0.25, 0.5);
  row(5); row(6); hand(0.75, 1);
  row(7); row(8); letGo();
  act(() => { useTransportStore.setState({ isPlaying: false }); releasePadLanes(); auto().setRecordMode(false); });
}

beforeAll(() => startPadSession(async () => ({}) as never, async () => () => {}));
beforeEach(async () => {
  auto().reset();
  useHistoryStore.getState().clearHistory();
  useTrackerStore.setState({
    patterns: ['p', 'q'].map((id) => ({ id, length: 64, channels: [{ instrumentId: null, rows: [] }, { instrumentId: null, rows: [] }] })),
    currentPatternIndex: 0, patternOrder: [0, 1],
  } as unknown as Partial<ReturnType<typeof useTrackerStore.getState>>);
  useTransportStore.setState({ isPlaying: true, currentRow: 0 });
  useXyPadStore.setState({ open: false, touch: null, hold: false, pressed: false, target: 'master', slots: DEFAULT_PAD_SLOTS, space: DEFAULT_PAD_SPACE });
  act(() => pad().setOpen(true));
  await settle();
  renderHook(() => useAutomationRecording());
  heard.length = 0;
});
afterEach(() => { cleanup(); releasePadLanes(); auto().reset(); useTransportStore.setState({ isPlaying: false }); });

it.each([['master', -1], ['channel:1', 1]])('a recorded gesture on %s plays back as the same events', async (target, channel) => {
  recordGesture(target);
  const byHand = events();
  expect(byHand).toEqual(['down 0.25 0.5', 'move 0.75 1', 'up']);
  expect(lane('pad.on', channel)).toEqual([[0, 0], [4, 1], [8, 0]]);

  act(() => { pad().setTarget('master'); useTransportStore.setState({ isPlaying: true }); });
  play(0, 3);
  expect(events()).toEqual([]);
  expect(pad().target).toBe(target);
  play(4, 12);
  expect(events()).toEqual(byHand);
  act(() => releasePadLanes());
  expect(pad().target).toBe('master');
});

it('a tap within one row lasts that row, and a hold over the pattern end goes on in the next pattern', () => {
  act(() => auto().setRecordMode(true));
  row(2); hand(0.5, 0.5); letGo();
  expect(lane('pad.on')).toEqual([[0, 0], [2, 1], [3, 0]]);
  row(62); hand(0.5, 0.5); row(63);
  act(() => { useTrackerStore.setState({ currentPatternIndex: 1 }); useTransportStore.setState({ currentRow: 0 }); });
  row(1); row(2); letGo();
  const next = auto().curves.find((c) => c.patternId === 'q' && c.parameter === 'pad.on');
  expect(next?.points.map((p) => [p.row, p.value])).toEqual([[0, 1], [1, 1], [2, 0]]);
});

it('stop with the hand down ends the take, and one undo removes the whole recording', async () => {
  act(() => auto().setRecordMode(true));
  row(4); hand(0.25, 0.5); row(5); row(6);
  act(() => useTransportStore.setState({ isPlaying: false }));
  expect(lane('pad.on')!.at(-1)![1]).toBe(0);
  expect(useHistoryStore.getState().undoStack).toHaveLength(1);
  act(() => { useTrackerStore.getState().undoEdit(); });
  await vi.waitFor(() => expect(auto().curves).toEqual([]));
});

it('the hand wins over the lane, and the lane goes on after it', () => {
  recordGesture();
  events();
  play(4, 5);
  hand(0.1, 0.1);
  play(6, 6);
  expect(pad().touch).toEqual({ x: 0.1, y: 0.1 });
  play(7, 8);
  expect(pad().touch).toEqual({ x: 0.1, y: 0.1 });
  letGo();
  play(4, 4);
  expect(pad().touch).toEqual({ x: 0.25, y: 0.5 });
});

it.each<[string, () => void]>([
  ['stop', () => releasePadLanes()],
  ['a pattern without pad lanes', () => playPadLanes('q', 0, undefined, 0)],
  ['the pattern looping to its start', () => playPadLanes('p', 0, undefined, 0)],
  ['a song without lanes', () => { auto().reset(); playPadLanes('p', 6, undefined, 0); }],
  ['the lane switched off', () => { auto().curves.forEach((c) => auto().updateCurve(c.id, { enabled: false })); playPadLanes('p', 6, undefined, 0); }],
])('%s while the lane is on gives dry', (_name, end) => {
  recordGesture();
  play(4, 6);
  expect(pad().touch).not.toBeNull();
  events();
  act(end);
  expect(pad().touch).toBeNull();
  expect(events()).toEqual(['up']);
});

it('a row still waiting for its time does not press the pad after stop', () => {
  recordGesture();
  vi.useFakeTimers();
  try {
    playPadLanes('p', 5, undefined, 0.1);
    releasePadLanes();
    vi.advanceTimersByTime(500);
    expect(pad().touch).toBeNull();
  } finally { vi.useRealTimers(); }
});

it('a hand that lifts before a scheduled row is heard is not pressed again by the lane', () => {
  vi.useFakeTimers();
  try {
    act(() => auto().setRecordMode(true));
    row(4); hand(0.5, 0.5); row(5);
    playPadLanes('p', 6, undefined, 0.1);
    letGo();
    act(() => { vi.advanceTimersByTime(500); });
    expect(pad().touch).toBeNull();
  } finally { vi.useRealTimers(); }
});

it('the song brings its own slots while it plays; the user\'s own are the saved ones and come back', () => {
  recordGesture();
  const song = { slots: DEFAULT_PAD_SLOTS.map((s) => ({ ...s, depth: 0.5 })), space: 0.2 };
  act(() => { auto().setPadSetup(song); useTransportStore.setState({ isPlaying: true }); });
  play(0, 4);
  expect(pad()).toMatchObject(song);
  act(() => pad().setPadKey('#'));
  expect(JSON.parse(localStorage.getItem('devilbox-xypad-v1')!).state).toMatchObject({ slots: DEFAULT_PAD_SLOTS, space: DEFAULT_PAD_SPACE, padKey: '#' });
  act(() => releasePadLanes());
  expect(pad()).toMatchObject({ slots: DEFAULT_PAD_SLOTS, space: DEFAULT_PAD_SPACE });
});

it('lanes of a song without a setup play a new pad at full Depth and Space 90', () => {
  recordGesture();
  auto().setPadSetup(null);
  play(4, 4);
  expect(pad()).toMatchObject({ open: true, space: 0.9 });
  expect(pad().slots.map((s) => s.depth)).toEqual([1, 1, 1, 1]);
  act(() => releasePadLanes());
});

it('reads the setup from a saved song, and drops a damaged or missing one', () => {
  recordGesture();
  expect(hasPadLanes(auto().curves)).toBe(true);
  const saved = JSON.parse(JSON.stringify({ automation: auto().curves, padSetup: auto().padSetup }));
  const base = { metadata: { name: 'x' }, bpm: 120, patterns: [{ id: 'p', channels: [] }], instruments: [] };
  expect(savedSongToApply({ ...base, ...saved } as never).extras).toMatchObject(saved);
  expect(savedSongToApply(base as never).extras?.padSetup).toBeUndefined();
  expect(readPadSetup({ slots: [{ on: true, program: 'nothing', depth: 1, axes: 'normal' }], space: 0.5 })).toBeNull();
});

it('offers the lanes with full names on a channel and seeds them at rest', () => {
  expect(getAutomatableParamsForChannel(0, 0).filter((p) => p.key.startsWith('pad.')).map((p) => p.name))
    .toEqual(['Effect Pad On', 'Effect Pad X', 'Effect Pad Y']);
  toggleChannelAutomationParam(0, 'p', 'pad.on');
  toggleChannelAutomationParam(0, 'p', 'pad.x');
  expect([lane('pad.on', 0), lane('pad.x', 0)]).toEqual([[[0, 0]], [[0, 0.5]]]);
});
