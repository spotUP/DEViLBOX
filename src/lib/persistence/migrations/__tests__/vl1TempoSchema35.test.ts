/**
 * The VL-Tone Tempo was slowest at both ends of the knob and fastest in the middle. It now runs from slowest to fastest,
 * and a rhythm saved before schema 35 keeps its tempo in every stored form.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { savedSongToApply, type SavedSongFields } from '@/lib/song/savedSong';
import { interpolateAutomationValue } from '@/types/automation';
import { DEFAULT_VL1, VL1_PRESETS } from '@engine/vl1/VL1Synth';
import { inlineWorkletImports } from '@/engine/__tests__/workletHarness';
import { getSynthLayout } from '@/constants/synthLayouts';
import { CURRENT_SCHEMA, migrateSavedProject, readStampedInstrument, stampInstrument } from '../index';
import { migrateUserPreset } from '../userPresetsV4';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});

/** Seconds per step the real worklet makes of a Tempo. */
const period = (() => {
  let Processor!: new (o: object) => { port: object; tempoPeriod: number; handleMessage(e: { data: unknown }): void };
  Object.assign(globalThis, {
    sampleRate: 48000, currentTime: 0,
    AudioWorkletProcessor: class { port = { postMessage() {} }; },
    registerProcessor: (_: string, c: typeof Processor) => { Processor = c; },
  });
  (0, eval)(inlineWorkletImports(readFileSync('public/vl1/VL1.worklet.js', 'utf8'), 'vl1'));
  const processor = new Processor({ processorOptions: { sampleRate: 48000 } });
  return (value: number) => {
    processor.handleMessage({ data: { type: 'setParam', index: 12, value } });
    return processor.tempoPeriod;
  };
})();
/** The same before schema 35. */
const oldPeriod = (value: number) => 0.17 + 0.034 * Math.abs(Math.round((value - 0.5) * 18));

const vl1 = (tempo?: number, synthType = 'VL1') =>
  ({ id: 1, name: 'x', type: 'synth', synthType, effects: [], volume: -8, pan: 0, vl1: { balance: 0.3, ...(tempo !== undefined && { tempo }) } });
const OLD = [0, 0.2, 0.45, 0.5, 0.55, 0.8, 1];
const INSTRUMENTS = [...OLD.map((t) => vl1(t)), vl1(), vl1(0.2, 'CZ101')];
const lane = (extra: object = {}) => ({
  id: 'c', patternId: 'p', channelIndex: 0, parameter: 'vl1.tempo', mode: 'curve', interpolation: 'linear', enabled: true,
  points: [{ row: 0, value: 0 }, { row: 16, value: 1 }, { row: 24, value: 0.75 }], ...extra,
});
const LANES = [lane(), lane({ blend: 'add' }), lane({ parameter: 'vl1.attack' })];
const song = (schemaVersion: number | undefined, lanes: object = { automation: LANES }) =>
  structuredClone({ ...(schemaVersion !== undefined && { schemaVersion }), metadata: { name: 'old' }, bpm: 125, patterns: [], patternOrder: [], instruments: INSTRUMENTS, ...lanes }) as unknown as SavedSongFields;
const tempo = (instrument: object) => (instrument as { vl1?: { tempo?: number } }).vl1?.tempo;

function expectConverted(instruments: object[]): void {
  OLD.forEach((old, i) => expect(period(tempo(instruments[i])!)).toBeCloseTo(oldPeriod(old), 9));
  expect([tempo(instruments[7]), tempo(instruments[8])]).toEqual([undefined, 0.2]);
  expect(instruments[0]).toMatchObject({ vl1: { balance: 0.3 } });
}
function expectLanes(lanes: unknown): void {
  const [knob, added, other] = lanes as Array<ReturnType<typeof lane>>;
  for (let row = 0; row <= 24; row++) {
    const at = (points: object) => interpolateAutomationValue(points as never, row, 'linear')!;
    expect(at(knob.points)).toBeCloseTo(1 - Math.abs(2 * at(LANES[0].points) - 1), 9);
  }
  expect([added, other]).toEqual(LANES.slice(1));
}

describe('VL-Tone tempo', () => {
  it('runs from slowest to fastest over the whole knob, between the same two tempos as before', () => {
    const turn = Array.from({ length: 10 }, (_, i) => period(i / 9));
    turn.slice(1).forEach((p, i) => expect(p).toBeLessThan(turn[i]));
    expect(turn[0]).toBeCloseTo(oldPeriod(0), 9);
    expect(turn[9]).toBeCloseTo(oldPeriod(0.5), 9);
  });

  it('the start value and the factory presets keep their tempo', () => {
    expect(period(DEFAULT_VL1.tempo!)).toBeCloseTo(oldPeriod(0.5), 9);
    const knob = getSynthLayout('VL1')!.sections!.flatMap((s) => s.controls).find((c) => 'key' in c && c.key === 'tempo');
    expect(knob).toMatchObject({ defaultValue: 1 });
    const presets = Object.entries(VL1_PRESETS).flatMap(([name, p]) => { const t = (p as { tempo?: number }).tempo; return t === undefined ? [] : [[name, Number(period(t).toFixed(3))]]; });
    expect(presets.length).toBeGreaterThan(20);
    expect(presets.filter(([, p]) => p !== 0.17)).toEqual([['Bossa Fantasy', 0.204], ['Samba Guitar', 0.204]]);
  });

  it('a saved project keeps its tempos and lanes, and is converted once', () => {
    const project = song(34);
    migrateSavedProject(project as never, 34);
    expectConverted(project.instruments);
    expectLanes(project.automation);
    expect(project.schemaVersion).toBe(CURRENT_SCHEMA);
    const applied = savedSongToApply(structuredClone(project));
    expectConverted(applied.instruments);
    expectLanes(applied.extras?.automation);
  });

  it('so does a song file, with or without a schema', () => {
    const nested = { automation: { p: { 0: { a: LANES[0], b: LANES[1], c: LANES[2] } } } };
    for (const version of [undefined, 34]) for (const lanes of [{ automation: LANES }, { automationCurves: LANES }, nested]) {
      const applied = savedSongToApply(song(version, lanes));
      expectConverted(applied.instruments);
      expectLanes(applied.extras?.automation);
    }
  });

  it('user presets and stored instruments are converted once', () => {
    const once = migrateUserPreset({ config: vl1(0.2), schemaVersion: 34 });
    expect(period(tempo(once.config)!)).toBeCloseTo(oldPeriod(0.2), 9);
    expect(migrateUserPreset(once)).toBe(once);
    const read = readStampedInstrument({ ...stampInstrument(vl1(0.2)), schemaVersion: 34 });
    expect(period(tempo(read)!)).toBeCloseTo(oldPeriod(0.2), 9);
    expect(readStampedInstrument(stampInstrument(read))).toEqual(read);
  });
});
