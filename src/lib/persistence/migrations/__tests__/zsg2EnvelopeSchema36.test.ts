/**
 * An old song with a ZSG-2 starts and ends its notes as fast as it was saved: before schema 36 the Attack and Release were
 * the level per sample (a higher knob was a shorter time), now they are times in seconds. Every stored form is converted once.
 */
import { describe, expect, it, vi } from 'vitest';
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import { savedSongToApply, type SavedSongFields } from '@/lib/song/savedSong';
import { STANDALONE_ROUTES } from '@/midi/performance/standalonePages';
import { usePresetStore, type UserPreset } from '@stores/usePresetStore';
import { CURRENT_SCHEMA, migrateSavedProject, readStampedInstrument, stampInstrument } from '../index';
import { migrateUserPreset } from '../userPresetsV4';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});

type Key = 'attack' | 'release';
const KEYS: Key[] = ['attack', 'release'];
/** Times of the old build, measured: a release never took more than 256 samples, its volume ramp was over by then. */
const seconds: Record<Key, (perSample: number) => number> = {
  attack: (perSample) => 1 / (perSample * 48000),
  release: (perSample) => Math.min(256, 1 / perSample) / 48000,
};
const OLD_MAX: Record<Key, number> = { attack: 0.1, release: 0.05 };
const chip = (parameters?: object, synthType = 'MAMEZSG2') =>
  ({ id: 1, name: 'x', type: 'synth', synthType, effects: [], volume: -8, pan: 0, ...(parameters && { parameters }) });
const lane = (key: string, extra: object = {}) => ({
  id: 'c', patternId: 'p', channelIndex: 0, parameter: `mamezsg2.${key}`, mode: 'curve', interpolation: 'linear', enabled: true,
  points: [{ row: 0, value: 0 }, { row: 8, value: 0.5, handleOut: { row: 2, value: 0.1 } }, { row: 16, value: 1 }], ...extra,
});
const INSTRUMENTS = [
  chip({ attack: 0.01, release: 0.01, volume: 200 }), chip({ release: 0.002 }), chip({ attack: 0 }),
  chip({ volume: 200 }), chip(), chip({ attack: 0.01, release: 0.01 }, 'MAMESWP00'),
];
const LANES = [lane('attack'), lane('release'), lane('release', { blend: 'add' }), lane('volume')];
const song = (schemaVersion: number | undefined, lanes: object = { automation: LANES }) =>
  structuredClone({
    ...(schemaVersion !== undefined && { schemaVersion }), metadata: { name: 'old' }, bpm: 125, patterns: [], patternOrder: [],
    instruments: INSTRUMENTS, ...lanes,
  }) as unknown as SavedSongFields;
const knobs = (instrument: object) => (instrument as { parameters?: Record<string, number> }).parameters;
/** What the engine gets from a lane value today. */
const played = (key: Key) => STANDALONE_ROUTES.find(([id]) => id === `mamezsg2.${key}`)![1].transform;

function expectConverted(instruments: object[]): void {
  const [both, release, attack, ...others] = instruments.map(knobs);
  expect(both!.attack).toBeCloseTo(seconds.attack(0.01), 9);
  expect(both!.release).toBeCloseTo(seconds.release(0.01), 9);
  expect(both!.volume).toBe(200);
  expect(Object.keys(release!)).toEqual(['release']);
  expect(release!.release).toBeCloseTo(256 / 48000, 9);
  expect(attack!.attack).toBeCloseTo(seconds.attack(0.0001), 9); // the engine's floor
  expect(others).toEqual(INSTRUMENTS.slice(3).map(knobs));
}
function expectLanes(lanes: unknown): void {
  const all = lanes as Array<ReturnType<typeof lane>>;
  KEYS.forEach((key, n) => {
    const old = (turn: number) => seconds[key](0.0001 + turn * (OLD_MAX[key] - 0.0001));
    const { points } = all[n];
    [0, 0.5, 1].forEach((turn, i) => expect(played(key)(points[i].value) / old(turn)).toBeCloseTo(1, 6));
    expect(played(key)(points[1].value + points[1].handleOut!.value) / old(0.6)).toBeCloseTo(1, 6);
  });
  expect(all.slice(2)).toEqual(LANES.slice(2));
}

describe('ZSG-2 attack and release of a song from before schema 36', () => {
  it('a saved project keeps its times and lanes, and is converted once', () => {
    const project = song(35);
    migrateSavedProject(project as never, 35);
    expectConverted(project.instruments);
    expectLanes(project.automation);
    expect(project.schemaVersion).toBe(CURRENT_SCHEMA);
    const applied = savedSongToApply(structuredClone(project));
    expectConverted(applied.instruments);
    expectLanes(applied.extras?.automation);
  });

  it('so does a song file, with or without a schema, and the file data is not written to', () => {
    const nested = { automation: { p: { 0: { a: LANES[0], b: LANES[1], c: LANES[2], d: LANES[3] } } } };
    for (const version of [undefined, 35]) {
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
    const old = () => chip({ attack: 0.01, release: 0.01 });
    const expectTimes = (instrument: object) =>
      KEYS.forEach((key) => expect(knobs(instrument)![key]).toBeCloseTo(seconds[key](0.01), 9));
    const once = migrateUserPreset({ config: old(), schemaVersion: 35 });
    expectTimes(once.config);
    expect(migrateUserPreset(once)).toBe(once);
    const read = readStampedInstrument({ ...stampInstrument(old()), schemaVersion: 35 });
    expectTimes(read);
    expect(readStampedInstrument(stampInstrument(read))).toEqual(read);

    const preset = {
      id: 'a', name: 'a', category: 'User', synthType: 'MAMEZSG2', tags: [], createdAt: 1, updatedAt: 1, config: old(), schemaVersion: 35,
    } as unknown as UserPreset;
    localStorage.setItem('devilbox-user-presets', JSON.stringify({ version: 7, state: { userPresets: [preset], rippedPresets: [], recentPresetIds: [] } }));
    for (let open = 0; open < 2; open++) {
      await usePresetStore.persist.rehydrate();
      expectTimes(usePresetStore.getState().userPresets[0].config);
      usePresetStore.getState().addToRecent('a'); // any change writes the store
    }
  });

  it.each(KEYS)('every time the old %s knob reached is on the knob of today', (key) => {
    const { min, max } = CHIP_SYNTH_DEFS.MAMEZSG2.parameters.find((p) => p.key === key)!;
    expect(min).toBeLessThanOrEqual(seconds[key](OLD_MAX[key]));
    expect(max).toBeGreaterThanOrEqual(seconds[key](0.0001));
    expect([played(key)(0), played(key)(1)].map((v) => Number(v.toFixed(9)))).toEqual([min, max]);
  });
});
