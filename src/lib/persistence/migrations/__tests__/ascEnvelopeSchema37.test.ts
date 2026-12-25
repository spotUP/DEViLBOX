/**
 * An old song with an Apple Sound Chip keeps its envelope: before schema 37 the Attack, Decay and Release were the level per
 * sample (a higher knob was a shorter time), now they are times in seconds. Every stored form is converted once.
 */
import { describe, expect, it, vi } from 'vitest';
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import { savedSongToApply, type SavedSongFields } from '@/lib/song/savedSong';
import { STANDALONE_ROUTES } from '@/midi/performance/standalonePages';
import { interpolateAutomationValue, type AutomationPoint } from '@/types/automation';
import { usePresetStore, type UserPreset } from '@stores/usePresetStore';
import { CURRENT_SCHEMA, migrateSavedProject, readStampedInstrument, stampInstrument } from '../index';
import { migrateUserPreset } from '../userPresetsV4';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});

const KEYS = ['attack', 'decay', 'release'];
/** The old engine held the level per sample between 0.0001 and 0.1. */
const seconds = (perSample: number) => 1 / (Math.min(0.1, Math.max(0.0001, perSample)) * 48000);
const chip = (parameters?: object, synthType = 'MAMEASC') =>
  ({ id: 1, name: 'x', type: 'synth', synthType, effects: [], volume: -8, pan: 0, ...(parameters && { parameters }) });
const lane = (key: string, extra: object = {}) => ({
  id: 'c', patternId: 'p', channelIndex: 0, parameter: `mameasc.${key}`, mode: 'curve', interpolation: 'linear', enabled: true,
  points: [{ row: 0, value: 0 }, { row: 32, value: 1 }, { row: 48, value: 0.02 }], ...extra,
});
const INSTRUMENTS = [
  chip({ attack: 0.01, decay: 0.002, release: 0.05, sustain: 0.7 }), chip({ release: 0 }), chip({ attack: 1, decay: 0.3 }),
  chip({ sustain: 0.7 }), chip(), chip({ attack: 0.01, decay: 0.01, release: 0.01 }, 'MAMESWP00'),
];
const LANES = [
  ...KEYS.map((key) => lane(key)),
  lane('attack', { mode: 'steps' }),
  lane('attack', { mode: 'bezier', points: [{ row: 0, value: 0.01, handleOut: { row: 2, value: 0.02 } }, { row: 8, value: 0.05 }] }),
  lane('release', { blend: 'add' }), lane('sustain'),
];
const song = (schemaVersion: number | undefined, lanes: object = { automation: LANES }) =>
  structuredClone({
    ...(schemaVersion !== undefined && { schemaVersion }), metadata: { name: 'old' }, bpm: 125, patterns: [], patternOrder: [],
    instruments: INSTRUMENTS, ...lanes,
  }) as unknown as SavedSongFields;
const knobs = (instrument: object) => (instrument as { parameters?: Record<string, number> }).parameters;
/** What the engine gets from a lane value today. */
const played = (key: string) => STANDALONE_ROUTES.find(([id]) => id === `mameasc.${key}`)![1].transform;

function expectConverted(instruments: object[]): void {
  const [all, release, high, ...others] = instruments.map(knobs);
  expect(all!.attack).toBeCloseTo(seconds(0.01), 9);
  expect(all!.decay).toBeCloseTo(seconds(0.002), 9);
  expect(all!.release).toBeCloseTo(seconds(0.05), 9);
  expect(all!.sustain).toBe(0.7);
  expect(Object.keys(release!)).toEqual(['release']);
  expect(release!.release).toBeCloseTo(seconds(0.0001), 9); // the old floor
  expect(high!.attack).toBeCloseTo(seconds(0.1), 9);        // the old ceiling
  expect(high!.decay).toBeCloseTo(seconds(0.1), 9);
  expect(others).toEqual(INSTRUMENTS.slice(3).map(knobs));
}
function expectLanes(lanes: unknown): void {
  const all = lanes as Array<{ points: AutomationPoint[] }>;
  KEYS.forEach((key, n) => {
    for (const { row, value } of LANES[n].points) {
      expect(played(key)(interpolateAutomationValue(all[n].points, row)!) / seconds(value)).toBeCloseTo(1, 6);
    }
    // Between the drawn points too: the old time was 1 / value, so a straight line there is a bent one now.
    for (let row = 0; row <= 48; row += 0.01) {
      const ratio = played(key)(interpolateAutomationValue(all[n].points, row)!) / seconds(interpolateAutomationValue(LANES[n].points, row)!);
      expect(Math.abs(Math.log(ratio))).toBeLessThan(0.2);
    }
  });
  const [steps, bezier, ...untouched] = all.slice(3);
  expect(steps.points.map((p) => p.row)).toEqual([0, 32, 48]);
  expect(bezier.points.map((p) => p.row)).toEqual([0, 8]);
  expect(played('attack')(bezier.points[0].value + bezier.points[0].handleOut!.value) / seconds(0.03)).toBeCloseTo(1, 6);
  expect(untouched).toEqual(LANES.slice(5));
}

describe('Apple Sound Chip envelope of a song from before schema 37', () => {
  it('a saved project keeps its times and lanes, and is converted once', () => {
    const project = song(36);
    migrateSavedProject(project as never, 36);
    expectConverted(project.instruments);
    expectLanes(project.automation);
    expect(project.schemaVersion).toBe(CURRENT_SCHEMA);
    const applied = savedSongToApply(structuredClone(project));
    expectConverted(applied.instruments);
    expectLanes(applied.extras?.automation);
  });

  it('so does a song file, with or without a schema, and the file data is not written to', () => {
    const nested = { automation: { p: { 0: Object.fromEntries(LANES.map((l, i) => [`k${i}`, l])) } } };
    for (const version of [undefined, 36]) {
      for (const lanes of [{ automation: LANES }, { automationCurves: LANES }, nested]) {
        const file = song(version, lanes);
        const applied = savedSongToApply(file);
        expectConverted(applied.instruments);
        expectLanes(applied.extras?.automation);
        expect(file).toEqual(song(version, lanes));
      }
    }
  });

  it('user presets and stamped instruments are converted once', async () => {
    const old = () => chip({ attack: 0.01, decay: 0.01, release: 0.01 });
    const expectTimes = (instrument: object) =>
      KEYS.forEach((key) => expect(knobs(instrument)![key]).toBeCloseTo(seconds(0.01), 9));
    const once = migrateUserPreset({ config: old(), schemaVersion: 36 });
    expectTimes(once.config);
    expect(migrateUserPreset(once)).toBe(once);
    const read = readStampedInstrument({ ...stampInstrument(old()), schemaVersion: 36 });
    expectTimes(read);
    expect(readStampedInstrument(stampInstrument(read))).toEqual(read);

    const preset = {
      id: 'a', name: 'a', category: 'User', synthType: 'MAMEASC', tags: [], createdAt: 1, updatedAt: 1, config: old(), schemaVersion: 36,
    } as unknown as UserPreset;
    localStorage.setItem('devilbox-user-presets', JSON.stringify({ version: 8, state: { userPresets: [preset], rippedPresets: [], recentPresetIds: [] } }));
    for (let open = 0; open < 2; open++) {
      await usePresetStore.persist.rehydrate();
      expectTimes(usePresetStore.getState().userPresets[0].config);
      usePresetStore.getState().addToRecent('a'); // any change writes the store
    }
  });

  it.each(KEYS)('every time the old %s knob reached is on the knob of today', (key) => {
    const { min, max } = CHIP_SYNTH_DEFS.MAMEASC.parameters.find((p) => p.key === key)!;
    expect(min).toBeLessThanOrEqual(seconds(0.1));
    expect(max).toBeGreaterThanOrEqual(seconds(0.0001));
    expect([played(key)(0), played(key)(1)].map((v) => Number(v.toFixed(9)))).toEqual([min, max]);
  });
});
