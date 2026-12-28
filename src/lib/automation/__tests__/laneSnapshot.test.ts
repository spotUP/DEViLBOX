import { describe, it, expect } from 'vitest';
import { buildLanesSnapshot, channelLaneInfo, chosenLane, laneValueAtRow } from '../laneSnapshot';
import { laneLabel } from '../laneNames';
import { laneRest } from '../laneRest';
import { songLaneKey } from '@engine/renderer/worker-types';
import { laneColor } from '../laneColors';
import { resolveAutomationParams } from '@hooks/useChannelAutomationParams';
import type { AutomationCurve } from '@typedefs/automation';

let n = 0;
const curve = (patternId: string, channelIndex: number, parameter: string, pairs: [number, number][]): AutomationCurve => ({
  id: `c${n++}`, patternId, channelIndex, parameter, mode: 'curve', interpolation: 'linear', enabled: true,
  points: pairs.map(([row, value]) => ({ row, value })),
});
const patterns = [{ id: 'p0', length: 16 }, { id: 'p1', length: 16 }];
const none = new Map<number, { activeParameter?: string }>();

describe('lane colour: one per parameter', () => {
  it('tells cutoff and resonance apart, and the other TB-303 knobs of one channel', () => {
    const keys = ['tb303.cutoff', 'tb303.resonance', 'tb303.envMod', 'tb303.decay', 'tb303.accent', 'tb303.volume', 'tb303.delayMix'];
    expect(new Set(keys.map(laneColor)).size).toBe(keys.length);
  });

  it('gives a parameter the same colour on every channel and every synth', () => {
    expect(laneColor('tb303.cutoff')).toBe(laneColor('tb303.cutoff'));
    expect(laneColor('generic.cutoff')).toBe(laneColor('tb303.cutoff'));
    expect(laneColor('some.unknownKnob')).toMatch(/^#[0-9a-f]{6}$/);
    const a = channelLaneInfo([curve('p0', 0, 'tb303.cutoff', [[0, 0], [8, 1]]), curve('p0', 3, 'tb303.cutoff', [[0, 1], [8, 0]])], none, 'p0', 0, 16);
    const b = channelLaneInfo([curve('p0', 3, 'tb303.cutoff', [[0, 1], [8, 0]])], none, 'p0', 3, 16);
    expect(a.lanes[0].color).toBe(b.lanes[0].color);
  });

  it('is the colour the parameter list carries', () => {
    const params = resolveAutomationParams({ synthType: 'TB303', editorMode: 'classic', songEngineSynthType: null });
    const of = (key: string) => params.find((p) => p.key === key)?.color;
    expect(of('tb303.cutoff')).toBe(laneColor('tb303.cutoff'));
    expect(of('tb303.cutoff')).not.toBe(of('tb303.resonance'));
  });
});

describe('chosen lane', () => {
  const curves = [
    curve('p0', 0, 'tb303.volume', [[0, 1], [15, 1]]),
    curve('p0', 0, 'tb303.decay', [[0, 0.5], [15, 0.6]]),
    curve('p0', 0, 'tb303.cutoff', [[0, 0.1], [15, 0.9]]),
  ];

  it('is the moving lane with the widest range when the channel has no active parameter', () => {
    const info = channelLaneInfo(curves, none, 'p0', 0, 16);
    expect(info.lanes.map((l) => [l.parameter, l.held])).toEqual([['tb303.volume', true], ['tb303.decay', false], ['tb303.cutoff', false]]);
    expect(info.lanes[0].value).toBe(1);
    expect(info.chosen).toBe('tb303.cutoff');
  });

  it('is the active parameter of the store when that lane moves, and not when it is held', () => {
    expect(channelLaneInfo(curves, new Map([[0, { activeParameter: 'tb303.decay' }]]), 'p0', 0, 16).chosen).toBe('tb303.decay');
    expect(channelLaneInfo(curves, new Map([[0, { activeParameter: 'tb303.volume' }]]), 'p0', 0, 16).chosen).toBe('tb303.cutoff');
    expect(chosenLane(undefined, [])).toBeNull();
  });
});

// The song lane (channel -1) is drawn behind its own column, 56 px here; a channel's lanes are stripes of bars.
const SONG = { songLaneWidth: 56 };
const songOf = (curves: AutomationCurve[], channelLanes = none, editing: { channelIndex: number; parameter: string } | null = null) =>
  buildLanesSnapshot(patterns, curves, channelLanes, editing, SONG)?.[songLaneKey('p0')]?.[0] ?? null;

describe('lanes worker message', () => {
  it('is null when no lane is drawn, so the renderers do nothing', () => {
    expect(buildLanesSnapshot(patterns, [], none)).toBeNull();
    expect(buildLanesSnapshot(patterns, [curve('p0', -1, 'mixer.filterPosition', [[0, 0.5], [15, 0.5]])], none, null, SONG)).toBeNull();
  });

  it('draws a song lane held away from rest as a thin straight line, never as the chosen lane', () => {
    const closed = curve('p0', -1, 'mixer.filterPosition', [[0, 0.85]]);
    for (const channelLanes of [none, new Map([[-1, { activeParameter: 'mixer.filterPosition' }]])]) {
      const ch = songOf([closed], channelLanes)!;
      expect(ch.chosen).toBeNull();
      expect(ch.others.map((l) => [l.parameter, l.color])).toEqual([['mixer.filterPosition', laneColor('mixer.filterPosition')]]);
      expect(ch.others[0].samples).toEqual(new Float32Array(64).fill(0.85));
    }
    expect(channelLaneInfo([closed], none, 'p0', -1, 16).chosen).toBeNull();
  });

  it.each([
    ['mixer.filterPosition', 0.5, 0.85], ['mixer.filterPosition', 64 / 127, 0.45], ['mixer.filterResonance', 0.05, 0.4],
    ['mixer.volume', 1, 0.7], ['mixer.pan', 0.5, 0], ['mixer.mute', 0, 1],
    ['performance.pitchBend', 0.5, 0.75], ['performance.aftertouch', 0, 0.3], ['pad.on', 0, 1], ['pad.x', 0.5, 0.1],
    ['dub.channelSend', 0, 0.6], ['dub.echoThrow', 0, 1],
  ])('%s held at %f is hidden in the song lane, at %f a line', (parameter, rest, away) => {
    expect(songOf([curve('p0', -1, parameter, [[0, rest], [15, rest]])])).toBeNull();
    expect(songOf([curve('p0', -1, parameter, [[0, away], [15, away]])])!.others).toHaveLength(1);
  });

  it('draws a held lane whose resting value is not known, and rests a blended lane where it changes nothing', () => {
    for (const parameter of ['tb303.cutoff', 'dub.echoWet', 'global.bpm', 'fx.unknown']) expect(laneRest({ parameter })).toBeNull();
    expect(laneRest({ parameter: 'tb303.cutoff', blend: 'add' })).toBe(0.5);
    expect(laneRest({ parameter: 'mixer.pan', blend: 'multiply' })).toBe(1);
  });

  it('carries every lane of a channel as a stripe of bars, held at rest too, in every pattern of the song', () => {
    const snap = buildLanesSnapshot(patterns, [
      curve('p0', 2, 'tb303.volume', [[0, 1], [15, 1]]),
      curve('p0', 2, 'tb303.decay', [[0, 0.5], [15, 0.6]]),
      curve('p1', 2, 'tb303.cutoff', [[0, 0.1], [15, 0.9]]),
      curve('p0', -1, 'global.bpm', [[0, 0.1], [15, 0.9]]),
    ], none)!;
    expect(Object.keys(snap)).toEqual(['p0', 'p1']);
    expect(snap.p0.slice(0, 2)).toEqual([null, null]);
    const ch = snap.p0[2]!;
    expect(ch.chosen).toBeNull();
    expect(ch.others).toEqual([]);
    expect(ch.stripes!.map((l) => l?.parameter ?? null)).toEqual(['tb303.volume', 'tb303.decay', null]);
    expect(snap.p1[2]!.stripes!.map((l) => l?.parameter ?? null)).toEqual([null, null, 'tb303.cutoff']);
    expect(ch.stripes![1]!.color).toBe(laneColor('tb303.decay'));
    expect(ch.stripes![1]!.bars).toHaveLength(16);
    expect(ch.stripes![1]!.bars![15]).toBeCloseTo(0.6, 5);
  });

  it('never dims the text of a channel: its open lane lies beside the notes; the song lane does dim', () => {
    const curves = (ch: number) => [curve('p0', ch, 'tb303.decay', [[0, 0.5], [15, 0.6]]), curve('p0', ch, 'tb303.cutoff', [[0, 0.1], [15, 0.9]])];
    expect(buildLanesSnapshot(patterns, curves(0), none, { channelIndex: 0, parameter: 'tb303.decay' })!.p0[0]!.dimText).toBeUndefined();
    const song = songOf(curves(-1), none, { channelIndex: -1, parameter: 'tb303.decay' })!;
    expect(song.dimText).toBe(true);
    expect(song.chosen?.parameter).toBe('tb303.decay');
  });

  it('reuses the samples and bars of an unchanged curve', () => {
    const c = curve('p0', 0, 'tb303.cutoff', [[0, 0.1], [15, 0.9]]);
    const a = buildLanesSnapshot(patterns, [c], none)!.p0[0]!.stripes![0]!;
    const b = buildLanesSnapshot(patterns, [c], none)!.p0[0]!.stripes![0]!;
    expect(b.samples).toBe(a.samples);
    expect(b.bars).toBe(a.bars);
  });
});

describe('part 2: editing, pointer, song lane', () => {
  const curves = [
    curve('p0', 0, 'tb303.cutoff', [[0, 0.1], [15, 0.9]]),
    curve('p0', 0, 'tb303.decay', [[0, 0.43], [15, 0.43]]),
    curve('p0', -1, 'dub.echoIntensity', [[0, 0], [15, 1]]),
  ];

  it('makes an edited held song lane the fill, at its value on every row', () => {
    const lane = songOf([curve('p0', -1, 'tb303.decay', [[0, 0.43], [15, 0.43]])], none, { channelIndex: -1, parameter: 'tb303.decay' })!;
    expect(lane.dimText).toBe(true);
    expect(lane.chosen!.color).toBe(laneColor('tb303.decay'));
    expect(lane.chosen!.samples.length).toBeGreaterThan(16);
    expect(new Set(Array.from(lane.chosen!.samples, (v) => Math.round(v * 1000)))).toEqual(new Set([430]));
  });

  it('marks the lane under the pointer', () => {
    expect(buildLanesSnapshot(patterns, curves, none)!.p0[0]!.strong).toBeUndefined();
    const snap = buildLanesSnapshot(patterns, curves, none, null, { hover: { channelIndex: 0, parameter: 'tb303.cutoff' } });
    expect(snap!.p0[0]!.strong).toBe('tb303.cutoff');
  });

  it('carries the song lane with its column width only when that column is shown', () => {
    expect(buildLanesSnapshot(patterns, curves, none)![songLaneKey('p0')]).toBeUndefined();
    const song = buildLanesSnapshot(patterns, curves, none, null, { songLaneWidth: 56 })![songLaneKey('p0')][0]!;
    expect(song.width).toBe(56);
    expect(song.chosen!.color).toBe(laneColor('dub.echoIntensity'));
  });

  it('reads a lane value at a row, and names a parameter no synth lists', () => {
    const info = channelLaneInfo(curves, none, 'p0', 0, 16);
    const cutoff = info.lanes.find((l) => l.parameter === 'tb303.cutoff')!;
    expect(laneValueAtRow(cutoff, 15)).toBeGreaterThan(laneValueAtRow(cutoff, 0));
    expect(laneValueAtRow(info.lanes.find((l) => l.held)!, 7)).toBeCloseTo(0.43, 5);
    expect(laneLabel('dub.echoIntensity').length).toBeGreaterThan(0);
    expect(laneLabel('dub.echoIntensity')).not.toContain('.');
  });
});
