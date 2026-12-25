/**
 * An old song with a KS0164 releases its notes as fast as it was saved: before schema 34 the Release was the level lost per
 * sample (a higher knob was a shorter release), now it is a time in seconds. Every stored form is converted once.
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

const seconds = (perSample: number) => 1 / (perSample * 48000);
const chip = (parameters?: object, synthType = 'MAMEKS0164') =>
  ({ id: 1, name: 'x', type: 'synth', synthType, effects: [], volume: -8, pan: 0, ...(parameters && { parameters }) });
const lane = (extra: object = {}) => ({
  id: 'c', patternId: 'p', channelIndex: 0, parameter: 'mameks0164.release', mode: 'curve', interpolation: 'linear', enabled: true,
  points: [{ row: 0, value: 0 }, { row: 8, value: 0.5, handleOut: { row: 2, value: 0.1 } }, { row: 16, value: 1 }], ...extra,
});
const INSTRUMENTS = [chip({ release: 0.002, volume: 0.5 }), chip({ release: 0.05 }), chip({ release: 0 }), chip({ volume: 0.8 }), chip(), chip({ release: 0.002 }, 'MAMESWP00')];
const LANES = [lane(), lane({ blend: 'add' }), lane({ parameter: 'mameks0164.attack' })];
const song = (schemaVersion: number | undefined, lanes: object = { automation: LANES }) =>
  structuredClone({ ...(schemaVersion !== undefined && { schemaVersion }), metadata: { name: 'old' }, bpm: 125, patterns: [], patternOrder: [], instruments: INSTRUMENTS, ...lanes }) as unknown as SavedSongFields;
const release = (instrument: object) => (instrument as { parameters?: { release?: number } }).parameters?.release;
/** What the engine gets from a lane value today. */
const played = STANDALONE_ROUTES.find(([id]) => id === 'mameks0164.release')![1].transform;

function expectConverted(instruments: object[]): void {
  const now = instruments.map(release);
  expect(now[0]).toBeCloseTo(seconds(0.002), 9);
  expect(now[1]).toBeCloseTo(seconds(0.05), 9);
  expect(now[2]).toBeCloseTo(seconds(0.0001), 9); // the engine's floor
  expect(now.slice(3)).toEqual([undefined, undefined, 0.002]);
  expect((instruments[0] as { parameters: object }).parameters).toMatchObject({ volume: 0.5 });
}
function expectLanes(lanes: unknown): void {
  const [knob, added, other] = lanes as Array<ReturnType<typeof lane>>;
  [0.0001, 0.02505, 0.05].forEach((old, i) => expect(played(knob.points[i].value) / seconds(old)).toBeCloseTo(1, 6));
  const { value, handleOut } = knob.points[1];
  expect(played(value + handleOut!.value) / seconds(0.0001 + 0.6 * 0.0499)).toBeCloseTo(1, 6);
  expect([added, other]).toEqual(LANES.slice(1));
}

describe('KS0164 release of a song from before schema 34', () => {
  it('a saved project keeps its times and lanes, and is converted once', () => {
    const project = song(33);
    migrateSavedProject(project as never, 33);
    expectConverted(project.instruments);
    expectLanes(project.automation);
    expect(project.schemaVersion).toBe(CURRENT_SCHEMA);
    const applied = savedSongToApply(structuredClone(project));
    expectConverted(applied.instruments);
    expectLanes(applied.extras?.automation);
  });

  it('so does a song file, with or without a schema, and the file data is not written to', () => {
    const nested = { automation: { p: { 0: { a: LANES[0], b: LANES[1], c: LANES[2] } } } };
    for (const version of [undefined, 33]) for (const lanes of [{ automation: LANES }, { automationCurves: LANES }, nested]) {
      const file = song(version, lanes);
      const applied = savedSongToApply(file);
      expectConverted(applied.instruments);
      expectLanes(applied.extras?.automation);
      expect(file).toEqual(song(version, lanes));
    }
  });

  it('user presets and stamped instruments are converted once', async () => {
    const once = migrateUserPreset({ config: chip({ release: 0.002 }), schemaVersion: 33 });
    expect(release(once.config)).toBeCloseTo(seconds(0.002), 9);
    expect(migrateUserPreset(once)).toBe(once);
    const stored = { ...stampInstrument(chip({ release: 0.002 })), schemaVersion: 33 };
    const read = readStampedInstrument(stored);
    expect(release(read)).toBeCloseTo(seconds(0.002), 9);
    expect(readStampedInstrument(stampInstrument(read))).toEqual(read);

    const preset = { id: 'a', name: 'a', category: 'User', synthType: 'MAMEKS0164', tags: [], createdAt: 1, updatedAt: 1, config: chip({ release: 0.002 }), schemaVersion: 33 } as unknown as UserPreset;
    localStorage.setItem('devilbox-user-presets', JSON.stringify({ version: 5, state: { userPresets: [preset], rippedPresets: [], recentPresetIds: [] } }));
    for (let open = 0; open < 2; open++) {
      await usePresetStore.persist.rehydrate();
      expect(release(usePresetStore.getState().userPresets[0].config)).toBeCloseTo(seconds(0.002), 9);
      usePresetStore.getState().addToRecent('a'); // any change writes the store
    }
  });

  it('every time the old knob reached is on the knob of today', () => {
    const { min, max } = CHIP_SYNTH_DEFS.MAMEKS0164.parameters.find((p) => p.key === 'release')!;
    expect(min).toBeLessThanOrEqual(seconds(0.05));
    expect(max).toBeGreaterThanOrEqual(seconds(0.0001));
    expect([played(0), played(1)].map((v) => Number(v.toFixed(9)))).toEqual([min, max]);
  });
});
