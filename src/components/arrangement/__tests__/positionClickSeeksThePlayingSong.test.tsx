/**
 * SID-POSITION-JUMP (owner 2026-12-25, hubbard-commando.sid playing): a position picked in the FT2 panel was refused
 * for a SID, and a click in the position sidebar did nothing. The sidebar and the pattern matrix told the store that
 * the click came from the replayer, so no song of any format was seeked. Real components, store and replayer; the
 * engines are fakes.
 */
import { describe, it, expect, vi, afterEach, beforeAll, beforeEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';

const h = vi.hoisted(() => ({ now: 10, warning: vi.fn(), mptSeek: vi.fn() }));
vi.mock('@engine/libopenmpt/LibopenmptEngine', () => ({
  LibopenmptEngine: { hasInstance: () => true, getInstance: () => ({ seekTo: h.mptSeek }) },
}));
vi.mock('tone', async (orig) => {
  const transport = { bpm: { value: 125 }, state: 'stopped', stop() {}, start() {}, cancel() {}, pause() {} };
  const node = () => ({ connect() {}, disconnect() {}, dispose() {}, gain: { value: 1, rampTo() {}, setValueAtTime() {}, cancelScheduledValues() {} } });
  return { ...(await orig<object>()), Gain: function () { return node(); }, Player: function () { return { ...node(), stop() {}, volume: { value: 0 } }; }, Panner: function () { return { ...node(), pan: { value: 0 } }; }, getContext: () => ({ rawContext: { state: 'running' }, resume: async () => undefined }), start: async () => undefined, context: { rawContext: { state: 'running' }, resume: async () => undefined }, now: () => h.now, getTransport: () => transport };
});
vi.mock('@engine/StereoSeparationNode', () => ({
  StereoSeparationNode: function () { return { inputTone: {}, outputTone: { connect() {}, disconnect() {} }, setSeparation() {}, dispose() {} }; },
}));
vi.mock('@engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => undefined });
  return { getToneEngine: () => engine };
});
vi.mock('@engine/dj/DeckScratchBuffer', () => ({
  DeckScratchBuffer: function () { return new Proxy({}, { get: (_t, key) => (key === 'then' ? undefined : () => undefined) }); },
  TRACKER_SCRATCH_BUFFER_ID: 'tracker',
}));
vi.mock('@stores/useNotificationStore', async (orig) => ({
  ...(await orig<object>()), notify: { success: vi.fn(), error: vi.fn(), warning: h.warning, info: vi.fn() },
}));

import { getTrackerReplayer, type TrackerReplayer, type TrackerSong } from '@engine/TrackerReplayer';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useTransportStore } from '@stores/useTransportStore';
import { PatternOrderSidebar } from '@components/arrangement/PatternOrderSidebar';
import { PatternMatrix } from '@components/arrangement/PatternMatrix';
import { PatternOrderList } from '@components/tracker/PatternOrderList';

const ORDER = [0, 1, 2, 3];
const POSITION_S = 64 * 0.12; // 64 rows of speed 6 at 125 BPM
const patterns = ORDER.map((i) => ({ id: `p${i}`, name: '', length: 64, channels: [] }));

/** A SID whose seek ends when the test says so. */
class FakeSid {
  seeks: number[] = [];
  finish: (() => void)[] = [];
  private seeking: Promise<void> = Promise.resolve();
  private canSeek: boolean;
  constructor(canSeek = true) { this.canSeek = canSeek; }
  seek(s: number): boolean {
    this.seeks.push(s);
    this.seeking = new Promise((done) => this.finish.push(done));
    return this.canSeek;
  }
  whenSeeked() { return this.seeking; }
  getSongSpeed() { return 1; }
  getRenderLatencySec() { return 0; }
  stop() {}
  dispose() {}
}

interface Inside { playing: boolean; useLibopenmptPlayback: boolean; c64SidEngine: unknown; sf2Engine: unknown; startScheduler(): void }

function playing(format: string, state: Partial<Inside>): TrackerReplayer {
  const r = getTrackerReplayer();
  r.loadSong({
    name: 'x', format, instruments: [], numChannels: 3, initialSpeed: 6, initialBPM: 125, restartPosition: 0,
    patterns, songPositions: ORDER, songLength: ORDER.length,
  } as unknown as TrackerSong);
  Object.assign(r, { playing: true, useLibopenmptPlayback: false, c64SidEngine: null, sf2Engine: null }, state);
  return r;
}

const row = (ui: HTMLElement, title: string) => ui.querySelector<HTMLElement>(`[title^="${title}"]`)!;
/** Each place a position is clicked. */
const PLACES: [string, (pos: number, keys?: object) => void][] = [
  ['position sidebar', (pos, keys) => { fireEvent.click(row(render(<PatternOrderSidebar />).container, `Pos ${pos} `), keys); }],
  ['pattern matrix', (pos, keys) => { fireEvent.click(row(render(<PatternMatrix />).container, `Position ${pos} `), keys); }],
  ['order list', (pos, keys) => { fireEvent.click(row(render(<PatternOrderList />).container, `Position ${pos}:`), keys); }],
];

// The first seek of a session loads the engine module; a playing MOD has it loaded.
beforeAll(async () => {
  playing('MOD', { useLibopenmptPlayback: true }).seekTo(1, 0);
  await import('@engine/libopenmpt/LibopenmptEngine');
  await vi.dynamicImportSettled();
  h.mptSeek.mockClear();
});
beforeEach(() => {
  h.now = 10;
  useTrackerStore.setState({ patterns: patterns as never, patternOrder: ORDER, currentPositionIndex: 0, currentPatternIndex: 0 });
  useTransportStore.setState({ currentRow: 0 });
});
afterEach(() => {
  cleanup();
  getTrackerReplayer().stop();
  vi.useRealTimers();
  h.warning.mockClear();
  h.mptSeek.mockClear();
});

describe.each(PLACES)('a click in the %s while the song plays', (_name, click) => {
  it('sends a SID to the time of the position', () => {
    const sid = new FakeSid();
    const r = playing('SID', { c64SidEngine: sid });
    click(2);
    expect(sid.seeks).toEqual([2 * POSITION_S]);
    expect(r.getCurrentPosition()).toBe(2);
    expect(h.warning).not.toHaveBeenCalled();
  });

  it('sends a MOD to the position', () => {
    const r = playing('MOD', { useLibopenmptPlayback: true });
    click(2);
    expect(h.mptSeek).toHaveBeenCalledWith(2, 0);
    expect(r.getCurrentPosition()).toBe(2);
  });
});

it('picking a range with Shift in the sidebar leaves the playback alone', () => {
  const sid = new FakeSid();
  playing('SID', { c64SidEngine: sid });
  PLACES[0][1](2, { shiftKey: true });
  expect(sid.seeks).toEqual([]);
});

it.each([
  ['a SID engine without a seek', () => ({ c64SidEngine: new FakeSid(false) })],
  ['SID Factory II', () => ({ c64SidEngine: new FakeSid(), sf2Engine: { dispose() {} } })],
])('%s stays where it plays and says so', (_name, engines) => {
  const r = playing('SID', engines());
  r.seekTo(2, 0);
  expect(r.getCurrentPosition()).toBe(0);
  expect(h.warning).toHaveBeenCalledWith(expect.stringContaining('not supported by C64SID'));
});

it('the rows wait at the new position until the last seek is done, then go on from now', async () => {
  vi.useFakeTimers();
  const sid = new FakeSid();
  const r = playing('SID', { c64SidEngine: sid });
  (r as unknown as Inside).startScheduler();
  const pass = async (seconds: number) => { h.now += seconds; await vi.advanceTimersByTimeAsync(30); };
  r.seekTo(1, 0);
  r.seekTo(3, 0);
  sid.finish[0](); // the older seek, cancelled by the newer one
  await pass(5);
  expect([r.getCurrentPosition(), (r as unknown as { pattPos: number }).pattPos]).toEqual([3, 0]);
  sid.finish[1]();
  await pass(0.02); // the scheduler works up to its look-ahead: no row of the 5 s is caught up
  expect((r as unknown as { pattPos: number }).pattPos).toBeLessThan(4);
  for (let i = 0; i < 10; i++) await pass(0.1);
  expect((r as unknown as { pattPos: number }).pattPos).toBeGreaterThan(6);
  expect(r.getCurrentPosition()).toBe(3);
});
