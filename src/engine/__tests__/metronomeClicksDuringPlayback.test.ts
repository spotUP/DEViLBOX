/**
 * METRONOME-TOGGLE-DEAD: the Metronome button set its state and nothing clicked during playback. The replayer now
 * reports every row with its audio time, and the metronome clicks on the rows that start a beat.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TrackerReplayer } from '../TrackerReplayer';
import { PlaybackCoordinator } from '../PlaybackCoordinator';
import { clickOnBeat } from '../metronomeClick';
import { useTransportStore } from '@/stores/useTransportStore';

const h = vi.hoisted(() => ({ clicks: [] as Array<[number, boolean]>, volume: 0 }));
vi.mock('tone', async (orig) => {
  const node = () => ({ connect() {}, disconnect() {}, dispose() {}, gain: { value: 1, rampTo() {}, setValueAtTime() {}, cancelScheduledValues() {} } });
  const context = { rawContext: { state: 'running', currentTime: 7 }, resume: async () => undefined };
  return { ...(await orig<object>()), Gain: function () { return node(); }, Panner: function () { return { ...node(), pan: { value: 0 } }; }, getContext: () => context, context, now: () => 7, immediate: () => 7 };
});
vi.mock('../StereoSeparationNode', () => ({
  StereoSeparationNode: function () { return { inputTone: {}, outputTone: { connect() {}, disconnect() {} }, setSeparation() {}, dispose() {} }; },
}));
vi.mock('../ToneEngine', () => {
  const click = {
    setMetronomeVolume: (v: number) => { h.volume = v; },
    triggerMetronomeClick: (time: number, downbeat: boolean) => { h.clicks.push([time, downbeat]); },
  };
  const engine = new Proxy(click, { get: (t, key) => Reflect.get(t, key) ?? (() => undefined) });
  return { getToneEngine: () => engine };
});

let start = 0;
/** Rows of a 64-row pattern that click at `speed`, and which of them are downbeats. */
function clicksAt(speed: number): { rows: number[]; downbeats: number[] } {
  useTransportStore.setState({ speed });
  h.clicks.length = 0;
  start += 1000;
  for (let row = 0; row < 64; row++) clickOnBeat(row, start + row * speed * 0.02);
  const rowOf = (time: number) => Math.round((time - start) / (speed * 0.02));
  return { rows: h.clicks.map(([t]) => rowOf(t)), downbeats: h.clicks.filter(([, d]) => d).map(([t]) => rowOf(t)) };
}

describe('the metronome clicks during playback', () => {
  beforeEach(() => {
    h.clicks.length = 0;
    useTransportStore.setState({ metronomeEnabled: true, metronomeVolume: 40, bpm: 125, speed: 6, timeSignature: [4, 4] });
  });

  it('clicks every fourth row at speed 6, with the first beat of each bar accented', () => {
    const { rows, downbeats } = clicksAt(6);
    expect(rows).toEqual(Array.from({ length: 16 }, (_, i) => i * 4));
    expect(downbeats).toEqual([0, 16, 32, 48]);
    expect(h.volume).toBe(40);
  });

  it('misses and doubles no beat at speeds that do not divide a beat', () => {
    for (const speed of [3, 5, 7]) {
      const beats = Math.ceil((64 * speed) / 24);
      const inPattern = Array.from({ length: beats }, (_, i) => Math.ceil((i * 24) / speed)).filter((row) => row < 64);
      expect(clicksAt(speed).rows, `speed ${speed}`).toEqual(inPattern);
    }
  });

  it('is silent while switched off', () => {
    useTransportStore.setState({ metronomeEnabled: false });
    expect(clicksAt(6).rows).toEqual([]);
  });

  it('clicks once when one row is reported twice', () => {
    clickOnBeat(4, 90000);
    clickOnBeat(4, 90000.05);
    expect(h.clicks).toHaveLength(1);
  });

  it('gets the time the row leaves a self-sequencing engine', () => {
    const c = new PlaybackCoordinator();
    c.stateRing.playing = true;
    c.context.songPositions = [0];
    c.context.audioContext = { currentTime: 3, outputLatency: 0.2, baseLatency: 0 } as unknown as AudioContext;
    const seen: Array<[number, number]> = [];
    c.onRowAudio = (row, time) => { seen.push([row, time]); };
    c.dispatchEnginePosition(4, 0, 3.01, false);
    expect(seen).toEqual([[4, 3.01]]);
  });

  it('gets scheduler rows until a registry engine reports its own', () => {
    const r = new TrackerReplayer();
    const internals = r as unknown as {
      song: unknown; _engineRowMeters: boolean; _lastEngineMeterRow: number;
      queueDisplayState(time: number, row: number, pattern: number, position: number, tick: number): void;
      publishEngineRow(row: number, songPos: number): void;
    };
    internals.song = { songPositions: [0], patterns: [] };
    const seen: Array<[number, number]> = [];
    r.onRowAudio = (row, time) => { seen.push([row, time]); };
    internals._engineRowMeters = true;
    internals._lastEngineMeterRow = -1;
    internals.queueDisplayState(5, 0, 0, 0, 0);
    internals.publishEngineRow(1, 0);
    internals._lastEngineMeterRow = 1;
    internals.queueDisplayState(6, 2, 0, 0, 0);
    expect(seen.map(([row]) => row)).toEqual([0, 1]);
    expect(seen[1][1]).toBe(7);
  });
});
