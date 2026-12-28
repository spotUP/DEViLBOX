// @vitest-environment node
/**
 * The VL-Tone Tune was the pitch factor itself: silent at 0 and never above normal pitch. It goes a half tone down and up now
 * (Casio VL-1 operation manual, specifications: pitch control +-1/2 tone, +-100 cents), normal pitch in the middle, and what
 * was saved before schema 41 keeps its pitch down to the new bottom. Pitches are measured in what the real worklet renders.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { savedSongToApply, type SavedSongFields } from '@/lib/song/savedSong';
import { blendLane, interpolateAutomationValue, type AutomationCurve } from '@/types/automation';
import type { InstrumentConfig } from '@typedefs/instrument';
import { DEFAULT_VL1, VL1Param, VL1_PRESETS, vl1TuneText, type VL1Config } from '@engine/vl1/VL1Synth';
import { inlineWorkletImports } from '@/engine/__tests__/workletHarness';
import { getSynthLayout } from '@/constants/synthLayouts';
import { STANDALONE_ROUTES } from '@/midi/performance/standalonePages';
import { formatNKSValue, SYNTH_PARAMETER_MAPS } from '@/midi/performance/synthParameterMaps';
import { CURRENT_SCHEMA, migrateSavedProject, readStampedInstrument, stampInstrument } from '../index';
import { migrateUserPreset } from '../userPresetsV4';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});

const RATE = 48000;
type Processor = { handleMessage(e: { data: unknown }): void; process(i: unknown[], o: Float32Array[][]): boolean };
const Vl1 = (() => {
  let made!: new (o: object) => Processor;
  Object.assign(globalThis, {
    sampleRate: RATE, currentTime: 0,
    AudioWorkletProcessor: class { port = { postMessage() {} }; },
    registerProcessor: (_: string, c: typeof made) => { made = c; },
  });
  (0, eval)(inlineWorkletImports(readFileSync('public/vl1/VL1.worklet.js', 'utf8'), 'vl1'));
  return made;
})();

/** One held A of the real worklet with a stored Tune. */
function render(tune: number): Float32Array {
  const p = new Vl1({ processorOptions: { sampleRate: RATE } });
  const send = (index: number, value: number) => p.handleMessage({ data: { type: 'setParam', index, value } });
  Object.entries({ ATTACK: 0, DECAY: 0, SUSTAIN_LEVEL: 0.9, SUSTAIN_TIME: 0.9, VIBRATO: 0, TREMOLO: 0, OCTAVE: 0.5, SOUND: 0 })
    .forEach(([key, value]) => send(VL1Param[key as keyof typeof VL1Param], value));
  send(VL1Param.TUNE, tune);
  p.handleMessage({ data: { type: 'noteOn', note: 57, velocity: 100 } });
  const out = new Float32Array(128 * 256);
  for (let i = 0; i < out.length; i += 128) p.process([], [[out.subarray(i, i + 128)]]);
  return out.subarray(8192);
}
/** The strongest frequency within two half tones of 440 Hz: note 57 in the middle octave sounds an octave up. */
function pitch(sound: Float32Array): number {
  const level = (hz: number) => {
    let re = 0, im = 0;
    sound.forEach((x, i) => {
      const w = x * (1 - Math.cos((2 * Math.PI * i) / sound.length));
      re += w * Math.cos((2 * Math.PI * hz * i) / RATE);
      im += w * Math.sin((2 * Math.PI * hz * i) / RATE);
    });
    return re * re + im * im;
  };
  let best = 440;
  for (const step of [20, 2, 0.2]) {
    const centre = best;
    const tries = Array.from({ length: 21 }, (_, i) => centre * 2 ** (((i - 10) * step) / 1200));
    best = tries.map((hz) => [level(hz), hz]).reduce((a, b) => (b[0] > a[0] ? b : a))[1];
  }
  return best;
}
const cents = (tune: number) => 1200 * Math.log2(pitch(render(tune)) / 440);
/** The pitch a Tune gave before schema 41, held at the lowest pitch of today. */
const oldCents = (factor: number) => Math.max(-100, 1200 * Math.log2(Math.max(1e-9, Math.min(1, factor))));
const storedCents = (tune: number) => (2 * tune - 1) * 100; // the law, once the rendered pitch has proven it

const vl1 = (tune?: number, extra: object = {}) =>
  ({ id: 1, name: 'x', type: 'synth', synthType: 'VL1', effects: [], volume: -8, pan: 0, vl1: { balance: 0.3, ...(tune !== undefined && { tune }) }, ...extra }) as unknown as InstrumentConfig;
const tuneOf = (i: object) => (i as { vl1: VL1Config }).vl1.tune;
const OLD = [0, 0.5, 0.94, 0.95, 0.98, 1, 1.5];
const INSTRUMENTS = [...OLD.map((t) => vl1(t)), vl1(), vl1(0.95, { synthType: 'CZ101' })];

const lane = (extra: Partial<AutomationCurve> = {}): AutomationCurve => ({
  id: 'c', patternId: 'p', channelIndex: 0, parameter: 'vl1.tune', mode: 'curve', interpolation: 'linear', enabled: true,
  points: [{ row: 0, value: 0 }, { row: 32, value: 1 }, { row: 48, value: 0.95 }, { row: 64, value: 1.2 }], ...extra,
});
const bezier: Partial<AutomationCurve> = { mode: 'bezier', points: [{ row: 0, value: 0.9, handleOut: { row: 10, value: 0.1 } }, { row: 64, value: 0.96, handleIn: { row: -12, value: 0.03 } }] };
const LANES = [
  ...[{}, { mode: 'steps' }, { interpolation: 'easeBoth' }, bezier].map((s) => lane(s as Partial<AutomationCurve>)),
  lane({ blend: 'multiply' }), lane({ blend: 'add', points: [{ row: 0, value: 0 }, { row: 64, value: 1 }] }), lane({ parameter: 'vl1.attack' }),
];
const song = (schemaVersion: number | undefined, lanes: object = { automation: LANES }) => structuredClone({
  ...(schemaVersion !== undefined && { schemaVersion }), metadata: { name: 'old' }, bpm: 125, patterns: [], patternOrder: [], instruments: INSTRUMENTS, ...lanes,
}) as unknown as SavedSongFields;

function expectInstruments(instruments: object[]): void {
  OLD.forEach((old, i) => expect(storedCents(tuneOf(instruments[i])!), `Tune ${old}`).toBeCloseTo(oldCents(old), 9));
  expect([tuneOf(instruments[7]), tuneOf(instruments[8])]).toEqual([undefined, 0.95]);
  expect(instruments[0]).toMatchObject({ vl1: { balance: 0.3 } });
}
function expectLanes(lanes: unknown): void {
  const at = (c: AutomationCurve, row: number) => interpolateAutomationValue(c.points, row, c.interpolation, c.mode)!;
  LANES.slice(0, -1).forEach((old, i) => {
    const converted = (lanes as AutomationCurve[])[i];
    for (let row = 0; row <= 64; row++) {
      const was = oldCents(blendLane(old.blend, 1, at(old, row)));
      expect(Math.abs(storedCents(blendLane(old.blend, 0.5, at(converted, row))) - was), `lane ${i} row ${row}`).toBeLessThan(0.1);
    }
  });
  expect((lanes as AutomationCurve[]).at(-1)).toEqual(LANES.at(-1));
}

describe('VL-Tone Tune', () => {
  it('sounds a half tone below normal pitch at the bottom, normal in the middle and a half tone above at the top', () => {
    for (const [tune, expected] of [[0, -100], [0.25, -50], [0.5, 0], [0.75, 50], [1, 100]]) {
      expect(Math.abs(cents(tune) - expected), `Tune ${tune}`).toBeLessThan(0.5);
    }
  });

  it('starts at normal pitch, in the presets too, and the knob and a controller show cents', () => {
    expect(new Set([DEFAULT_VL1, ...Object.values(VL1_PRESETS)].map((p) => p.tune))).toEqual(new Set([0.5]));
    const knob = getSynthLayout('VL1')!.sections!.flatMap((s) => s.controls).find((c) => 'key' in c && c.key === 'tune');
    expect(knob).toMatchObject({ min: 0, max: 1, defaultValue: 0.5, bipolar: true, formatValue: vl1TuneText });
    expect([0, 0.5, 0.75, 1].map(vl1TuneText)).toEqual(['-100 cents', '0 cents', '+50 cents', '+100 cents']);
    const page = SYNTH_PARAMETER_MAPS.VL1!.find((p) => p.id === 'vl1.tune')!;
    expect([0, 0.5, 1].map((v) => formatNKSValue(page, v))).toEqual(['-100 cents', '0 cents', '100 cents']);
    const route = STANDALONE_ROUTES.find(([id]) => id === 'vl1.tune')![1];
    expect([route.path, ...[0, 0.5, 1].map(route.transform)]).toEqual(['vl1.tune', 0, 0.5, 1]);
  });

  it('a saved project keeps its pitches and lanes, and is converted once', () => {
    const project = song(40);
    migrateSavedProject(project as never, 40);
    expectInstruments(project.instruments);
    expectLanes(project.automation);
    expect(project.schemaVersion).toBe(CURRENT_SCHEMA);
    const saved = structuredClone(project);
    const applied = savedSongToApply(structuredClone(project));
    expectInstruments(applied.instruments);
    expect(applied.extras?.automation).toEqual(saved.automation);
    migrateSavedProject(project as never, CURRENT_SCHEMA);
    expect(project).toEqual(saved);
    // heard, not only computed: a song with Tune 0.95 and 0.5
    expect(Math.abs(cents(tuneOf(saved.instruments[3])!) - oldCents(0.95))).toBeLessThan(0.5);
    expect(Math.abs(cents(tuneOf(saved.instruments[1])!) + 100)).toBeLessThan(0.5);
  });

  it('so does a song file', () => {
    const nested = { automation: { p: { 0: Object.fromEntries(LANES.map((l, i) => [i, l])) } } };
    for (const lanes of [{ automation: LANES }, { automationCurves: LANES }, nested]) {
      const applied = savedSongToApply(song(40, lanes));
      expectInstruments(applied.instruments);
      expectLanes(applied.extras?.automation);
    }
    expectInstruments(savedSongToApply(song(undefined)).instruments);
  });

  it('user presets and stored instruments are converted once', () => {
    const once = migrateUserPreset({ config: vl1(0.95), schemaVersion: 40 });
    expect(storedCents(tuneOf(once.config)!)).toBeCloseTo(oldCents(0.95), 9);
    expect(migrateUserPreset(once)).toBe(once);
    const read = readStampedInstrument({ ...stampInstrument(vl1(0.95)), schemaVersion: 40 });
    expect(storedCents(tuneOf(read)!)).toBeCloseTo(oldCents(0.95), 9);
    expect(readStampedInstrument(stampInstrument(read))).toEqual(read);
  });

  it('macros and modulators on Tune keep the pitch of their furthest swing', () => {
    const sources = [{ id: 'm', kind: 'macro', name: 'M', value: 0 }, { id: 'l', kind: 'lfo', name: 'L', shape: 'sine', sync: 'free', rateHz: 1 }];
    const amounts = (tune: number | undefined, routes: Array<[string, number, string?]>) => {
      const modulators = { sources, routes: routes.map(([sourceId, amount, parameter = 'vl1.tune']) => ({ sourceId, amount, parameter })) };
      const read = readStampedInstrument({ ...vl1(tune, { modulators }), schemaVersion: 40 } as InstrumentConfig);
      return read.modulators!.routes.map((r) => r.amount * 200);
    };
    const [down, up, swing, back, other] = amounts(undefined, [['m', -0.03], ['m', 0.4], ['l', 0.03], ['l', -0.5], ['m', 0.5, 'vl1.attack']]);
    expect(down).toBeCloseTo(oldCents(0.97), 9);
    expect([up, other]).toEqual([0, 100]);
    expect(swing).toBeCloseTo(-oldCents(0.97), 9);
    expect(back).toBeCloseTo(-100, 9);
    expect(amounts(0.95, [['m', 0.02]])[0]).toBeCloseTo(oldCents(0.97) - oldCents(0.95), 9);
  });
});
