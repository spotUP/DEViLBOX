/**
 * The upper half of the VL-Tone Tune knob did nothing on a controller or lane, and the rhythm Beguine could not be reached.
 * Both knobs cover what the engine takes now, and the lanes of a song saved before schema 40 play as they did.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { savedSongToApply, type SavedSongFields } from '@/lib/song/savedSong';
import { blendLane, interpolateAutomationValue, type AutomationCurve } from '@/types/automation';
import { VL1Param, VL1_RHYTHM_NAMES, VL1_SOUND_NAMES } from '@engine/vl1/VL1Synth';
import { inlineWorkletImports } from '@/engine/__tests__/workletHarness';
import { STANDALONE_ROUTES } from '@/midi/performance/standalonePages';
import { SYNTH_PARAMETER_MAPS } from '@/midi/performance/synthParameterMaps';
import { CURRENT_SCHEMA, migrateSavedProject } from '../index';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});

/** What the real worklet makes of a stored value. */
const worklet = (() => {
  type P = { voice: { tune: number }; rhythm: { rhythm: number }; handleMessage(e: { data: unknown }): void };
  let Processor!: new (o: object) => P;
  Object.assign(globalThis, {
    sampleRate: 48000, currentTime: 0,
    AudioWorkletProcessor: class { port = { postMessage() {} }; },
    registerProcessor: (_: string, c: typeof Processor) => { Processor = c; },
  });
  (0, eval)(inlineWorkletImports(readFileSync('public/vl1/VL1.worklet.js', 'utf8'), 'vl1'));
  const p = new Processor({ processorOptions: { sampleRate: 48000 } });
  const send = (index: number, value: number) => p.handleMessage({ data: { type: 'setParam', index, value } });
  return {
    tune: (v: number) => { send(VL1Param.TUNE, v); return p.voice.tune; },
    rhythm: (v: number) => { send(VL1Param.RHYTHM, v); return p.rhythm.rhythm; },
  };
})();
type Knob = keyof typeof worklet;
const route = (key: string) => STANDALONE_ROUTES.find(([id]) => id === `vl1.${key}`)![1].transform;
const now = { tune: (n: number) => worklet.tune(route('tune')(n)), rhythm: (n: number) => worklet.rhythm(route('rhythm')(n)) };
/** The two routes before schema 40. */
const before = { tune: (n: number) => worklet.tune(0.5 + n), rhythm: (n: number) => worklet.rhythm(Math.round(n * 9) / 10) };

const lane = (parameter: string, extra: Partial<AutomationCurve> = {}): AutomationCurve => ({
  id: 'c', patternId: 'p', channelIndex: 0, parameter, mode: 'curve', interpolation: 'linear', enabled: true,
  points: [{ row: 0, value: 0 }, { row: 32, value: 1 }, { row: 48, value: 0.3 }, { row: 64, value: 0.95 }], ...extra,
});
const bezier: Partial<AutomationCurve> = { mode: 'bezier', points: [{ row: 0, value: 0.1, handleOut: { row: 10, value: 0.8 } }, { row: 32, value: 0.9, handleIn: { row: -12, value: -0.7 } }, { row: 64, value: 0.2 }] };
const SHAPES: Array<Partial<AutomationCurve>> = [{}, { mode: 'steps' }, { interpolation: 'easeBoth' }, { interpolation: 'exponential' }, bezier];
const PLAYED = SHAPES.flatMap((s) => [lane('vl1.tune', s), lane('vl1.rhythm', s)]);
const KEPT = [lane('vl1.tune', { blend: 'add' }), lane('vl1.rhythm', { blend: 'add' }), lane('vl1.attack')];
const LANES = [...PLAYED, ...KEPT, lane('vl1.tune', { blend: 'multiply' })];
const song = (schemaVersion?: number, lanes: object = { automation: LANES }) => structuredClone({
  ...(schemaVersion !== undefined && { schemaVersion }), metadata: { name: 'old' }, bpm: 125, patterns: [], patternOrder: [], instruments: [], ...lanes,
}) as unknown as SavedSongFields;

const at = (c: AutomationCurve, row: number) => interpolateAutomationValue(c.points, row, c.interpolation, c.mode)!;
function expectSameSound(lanes: unknown): void {
  const converted = lanes as AutomationCurve[];
  PLAYED.forEach((old, i) => {
    const knob = old.parameter.slice(4) as Knob;
    for (let row = 0; row <= 64; row++) {
      expect(now[knob](at(converted[i], row)), `${old.parameter} ${old.mode} ${old.interpolation} row ${row}`).toBeCloseTo(before[knob](at(old, row)), 9);
    }
  });
  expect(converted.slice(PLAYED.length, -1)).toEqual(KEPT);
  // Tune at its start value 1: the old knob stood at 0.5 for it, the new one at 1
  for (let row = 0; row <= 64; row++) {
    expect(now.tune(blendLane('multiply', 1, at(converted.at(-1)!, row)))).toBeCloseTo(before.tune(blendLane('multiply', 0.5, at(LANES.at(-1)!, row))), 9);
    expect(now.tune(blendLane('add', 1, Math.max(0.25, at(KEPT[0], row))))).toBeCloseTo(before.tune(blendLane('add', 0.5, Math.max(0.25, at(KEPT[0], row)))), 9);
  }
}

describe('VL-Tone Tune and Rhythm from a controller or a lane', () => {
  it('Tune moves the pitch over the whole knob and Rhythm reaches all ten rhythms', () => {
    for (const n of [0, 0.25, 0.5, 0.75, 1]) expect(now.tune(n)).toBeCloseTo(n, 9);
    expect(VL1_RHYTHM_NAMES.map((_, i) => now.rhythm(i / 9))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(new Set(Array.from({ length: 10 }, (_, i) => before.rhythm(i / 9))).size).toBe(9); // the fault
  });

  it('the controller page shows the names of the engine', () => {
    const names = (id: string) => SYNTH_PARAMETER_MAPS.VL1!.find((p) => p.id === id)!.valueStrings;
    expect(names('vl1.sound')).toEqual(VL1_SOUND_NAMES);
    expect(names('vl1.rhythm')).toEqual(VL1_RHYTHM_NAMES);
  });

  it('a saved project keeps what its lanes play, and is converted once', () => {
    const project = song(39);
    migrateSavedProject(project as never, 39);
    expectSameSound(project.automation);
    expect(project.schemaVersion).toBe(CURRENT_SCHEMA);
    const saved = structuredClone(project.automation);
    expect(savedSongToApply(structuredClone(project)).extras?.automation).toEqual(saved);
    migrateSavedProject(project as never, CURRENT_SCHEMA);
    expect(project.automation).toEqual(saved);
  });

  it('so does a song file, with or without a schema', () => {
    for (const version of [undefined, 39]) for (const lanes of [{ automation: LANES }, { automationCurves: LANES }]) {
      expectSameSound(savedSongToApply(song(version, lanes)).extras?.automation);
    }
  });
});
