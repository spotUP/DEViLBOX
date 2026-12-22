/** Add and multiply lanes, song lanes, and the pitch wheel / aftertouch lanes, through the per-row playback path. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const live = vi.hoisted(() => ({ synths: [] as unknown[] }));
vi.mock('@/engine/ToneEngine', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  getToneEngine: () => ({ instancesOf: () => live.synths }),
}));

import { AutomationPlayer } from '@/engine/AutomationPlayer';
import { getManualOverrideManager } from '@/engine/ManualOverrideManager';
import { playingSongRow } from '@/lib/automation/songRows';
import { useMixerStore } from '@/stores/useMixerStore';
import type { Pattern } from '@typedefs';
import { SONG_LANE_PATTERN_ID, blendLane, type AutomationCurve, type LaneBlend } from '@typedefs/automation';

const lane = (patternId: string, parameter: string, points: Array<[number, number]>, blend?: LaneBlend, channelIndex = 0): AutomationCurve => ({
  id: `${patternId}-${parameter}`, patternId, channelIndex, parameter, mode: 'curve', interpolation: 'linear', enabled: true,
  points: points.map(([row, value]) => ({ row, value })), ...(blend && { blend }),
});
const pattern = (id: string, length = 64): Pattern => ({
  id, length, channels: [{ instrumentId: 1, rows: Array.from({ length }, () => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 })) }],
} as unknown as Pattern);

type Applied = (instrumentId: number, parameter: string, value: number) => void;

function setup(...curves: AutomationCurve[]) {
  const player = new AutomationPlayer();
  const apply = vi.spyOn(player as unknown as { applyParameter: Applied }, 'applyParameter');
  if (!curves.some((c) => c.parameter.startsWith('performance.'))) apply.mockImplementation(() => {});
  const data: Record<string, Record<number, Record<string, AutomationCurve>>> = {};
  for (const c of curves) ((data[c.patternId] ??= {})[c.channelIndex] ??= {})[c.parameter] = c;
  player.setAutomationData(data);
  player.setPattern(pattern('p1'));
  /** What the row sent for the lane, or null. */
  const at = (row: number, songRow?: number, parameter = 'mixer.pan'): number | null => {
    apply.mockClear();
    player.processPatternRow(row, undefined, songRow);
    const calls = apply.mock.calls.filter((c) => c[1] === parameter);
    return calls.length > 0 ? calls[calls.length - 1][2] : null;
  };
  return { player, apply, at };
}
/** Pan -1..1; its lane value is (pan + 1) / 2. */
const setPan = (pan: number) => useMixerStore.setState((s) => ({ channels: s.channels.map((c, i) => (i === 0 ? { ...c, pan } : c)) }));

beforeEach(() => { live.synths = []; setPan(0); getManualOverrideManager().clearAll(); });

describe('blend maths', () => {
  it('replace sets, add moves from the centre, multiply scales, all inside 0..1', () => {
    expect(blendLane(undefined, 0.3, 0.8)).toBe(0.8);
    expect(blendLane('add', 0.3, 0.5)).toBeCloseTo(0.3);
    expect(blendLane('add', 0.3, 0.6)).toBeCloseTo(0.5);
    expect(blendLane('add', 0.3, 0)).toBe(0);
    expect(blendLane('add', 0.3, 1)).toBe(1);
    expect(blendLane('multiply', 0.3, 1)).toBeCloseTo(0.3);
    expect(blendLane('multiply', 0.6, 0.5)).toBeCloseTo(0.3);
  });
});

describe('a blended lane in playback', () => {
  it('follows the knob and gives it back when the lane ends or playback stops', () => {
    const { player, apply, at } = setup(lane('p1', 'mixer.pan', [[0, 0.6]], 'add'));
    expect(at(0)).toBeCloseTo(0.7);
    setPan(-0.4);
    expect(at(1)).toBeCloseTo(0.5);
    player.setPattern(pattern('p2'));
    expect(at(0)).toBeCloseTo(0.3);
    expect(at(1)).toBeNull();
    player.setPattern(pattern('p1'));
    at(0);
    apply.mockClear();
    player.releaseLanes();
    expect(apply.mock.calls.map((c) => c[2])).toEqual([expect.closeTo(0.3)]);
  });

  it('a lane saved without a mode still sets the value and is not taken back', () => {
    const { player, apply, at } = setup(lane('p1', 'mixer.pan', [[0, 0.9]]));
    expect(at(0)).toBeCloseTo(0.9);
    apply.mockClear();
    player.releaseLanes();
    expect(apply).not.toHaveBeenCalled();
  });

  it('a target without a readable knob is set, not blended', () => {
    const { at } = setup(lane('p1', 'mixer.filterPosition', [[0, 0.8]], 'multiply'));
    expect(at(0, undefined, 'mixer.filterPosition')).toBeCloseTo(0.8);
  });
});

describe('a song lane', () => {
  const song = { order: [0, 1, 0], loopPosition: 0, patterns: [{ length: 64 }, { length: 32 }] };
  const rowAt = (position: number, row: number) => playingSongRow({ order: song.order, position, row }, song);

  it('runs on over a pattern change and is right after a jump', () => {
    const { player, at } = setup(lane(SONG_LANE_PATTERN_ID, 'mixer.pan', [[0, 0], [160, 1]]));
    expect(at(32, rowAt(0, 32))).toBeCloseTo(0.2);
    player.setPattern(pattern('p2', 32));
    expect(at(16, rowAt(1, 16))).toBeCloseTo(0.5);
    player.setPattern(pattern('p1'));
    expect(at(32, rowAt(2, 32))).toBeCloseTo(0.8);
    expect(at(0, rowAt(0, 0))).toBeCloseTo(0);
  });

  it('keeps its place while one pattern loops', () => {
    expect(playingSongRow({ order: [1], position: 0, row: 4 }, { ...song, loopPosition: 1 })).toBe(68);
  });

  it('is the base of an adding pattern lane, and a replacing pattern lane wins over it', () => {
    const songLane = lane(SONG_LANE_PATTERN_ID, 'mixer.pan', [[0, 0.4]]);
    expect(setup(songLane, lane('p1', 'mixer.pan', [[0, 0.6]], 'add')).at(0, 0)).toBeCloseTo(0.6);
    expect(setup(songLane, lane('p1', 'mixer.pan', [[0, 0.9]])).at(0, 0)).toBeCloseTo(0.9);
  });
});

describe('pitch bend and aftertouch lanes', () => {
  it('reach a synth that takes them and return to rest on stop', () => {
    const synth = { pitchBend: vi.fn(), midiIn: vi.fn() };
    live.synths = [synth];
    const { player } = setup(lane('p1', 'performance.pitchBend', [[0, 1]]), lane('p1', 'performance.aftertouch', [[0, 1]]));
    player.processPatternRow(0);
    expect(synth.midiIn).toHaveBeenLastCalledWith(0xD0, 127, 0);
    expect(synth.pitchBend).toHaveBeenCalled();
    const bent = synth.pitchBend.mock.lastCall;
    player.releaseLanes();
    expect(synth.midiIn).toHaveBeenLastCalledWith(0xD0, 0, 0);
    expect(synth.pitchBend.mock.lastCall).not.toEqual(bent);
  });

  it('do nothing on a synth that takes neither', () => {
    live.synths = [{}];
    const { player } = setup(lane('p1', 'performance.pitchBend', [[0, 1]]), lane('p1', 'performance.aftertouch', [[0, 1]]));
    expect(() => player.processPatternRow(0)).not.toThrow();
  });
});
