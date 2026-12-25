/**
 * An old song with ZynAddSubFX keeps its sound. Before schema 38 the SUB filter stages were stored as a seventh of the count the
 * engine got, and the Chorus Preset went to effect slot 2 while the Chorus Type went to slot 1.
 */
import { describe, expect, it, vi } from 'vitest';
import { ZYNADDSUBFX_LAYOUT } from '@/constants/synthLayouts/zynaddsubfx';
import { savedSongToApply, type SavedSongFields } from '@/lib/song/savedSong';
import { interpolateAutomationValue, type AutomationPoint } from '@/types/automation';
import { usePresetStore, type UserPreset } from '@stores/usePresetStore';
import { CURRENT_SCHEMA, migrateSavedProject, readStampedInstrument, stampInstrument } from '../index';
import { migrateUserPreset } from '../userPresetsV4';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});

/** What the engine was given before schema 38, and is given now. */
const oldStages = (v: number) => Math.min(127, Math.round(v * 7));
const newStages = (v: number) => Math.min(127, Math.round(v));

const zyn = (zynaddsubfx?: object, extra: object = {}) =>
  ({ id: 1, name: 'x', type: 'synth', synthType: 'ZynAddSubFX', effects: [], volume: -8, pan: 0, ...(zynaddsubfx && { zynaddsubfx }), ...extra });
const XML = { zynaddsubfxXml: '<xml/>' };

/** [stored before, stored now] */
const CASES: Array<[object, object | undefined]> = [
  [zyn({ subNumHarmonics: 8 }), { subNumHarmonics: 56 }],
  [zyn({ subNumHarmonics: 1 }), { subNumHarmonics: 7 }],
  [zyn({ subNumHarmonics: 64 }), { subNumHarmonics: 127 }],
  [zyn({ subEnable: 1 }), { subEnable: 1, subNumHarmonics: 56 }],
  [zyn(), { subNumHarmonics: 56 }],
  // A preset that a flat instrument stored was silent after a reload: slot 1 played preset 0.
  [zyn({ subNumHarmonics: 8, chorusWet: 3 / 7, chorusRate: 0.3 }), { subNumHarmonics: 56, chorusWet: 3 / 7, chorusRate: 0 }],
  // With an instrument document the read-back count is a seventh, and a turned preset had put a Chorus in slot 2.
  [zyn({ subNumHarmonics: 2 / 7 }, XML), { subNumHarmonics: 2 }],
  [zyn({ chorusWet: 0, chorusRate: 2 / 7 }, XML), { chorusWet: 3 / 7, chorusRate: 2 / 7 }],
  [zyn({ chorusWet: 1 / 7, chorusRate: 2 / 7 }, XML), { chorusWet: 1 / 7, chorusRate: 0 }],
  [zyn({ ampAttack: 0.3 }, XML), { ampAttack: 0.3 }],
  [zyn(undefined, XML), undefined],
  [{ ...zyn(), synthType: 'Synth' }, undefined],
];
const LANE = 'knob.zynaddsubfx.subNumHarmonics';
const lane = (extra: object = {}) => ({
  id: 'c', patternId: 'p', channelIndex: 0, parameter: LANE, mode: 'curve', interpolation: 'linear', enabled: true,
  points: [{ row: 0, value: 0 }, { row: 32, value: 0.2 }, { row: 48, value: 1 }], ...extra,
});
const LANES = [lane(), lane({ blend: 'add' }), lane({ parameter: 'knob.zynaddsubfx.chorusWet' })];
const song = (schemaVersion: number | undefined, lanes: object = { automation: LANES }) =>
  structuredClone({
    ...(schemaVersion !== undefined && { schemaVersion }), metadata: { name: 'old' }, bpm: 125, patterns: [], patternOrder: [],
    instruments: CASES.map(([before]) => before), ...lanes,
  }) as unknown as SavedSongFields;
const stored = (instrument: object) => (instrument as { zynaddsubfx?: Record<string, number> }).zynaddsubfx;

function expectConverted(instruments: object[]): void {
  instruments.forEach((instrument, i) => {
    const now = CASES[i][1];
    if (now) expect(stored(instrument), `case ${i}`).toMatchObject(now);
    else expect(stored(instrument)?.subNumHarmonics, `case ${i}`).toBeUndefined();
  });
}
const findKnob = (node: unknown): { min: number; max: number } | undefined => {
  if (!node || typeof node !== 'object') return undefined;
  if ((node as { key?: string }).key === 'subNumHarmonics') return node as { min: number; max: number };
  for (const inner of Object.values(node)) { const hit = findKnob(inner); if (hit) return hit; }
  return undefined;
};
const knob = findKnob(ZYNADDSUBFX_LAYOUT)!;
function expectLanes(lanes: unknown): void {
  const [stages, ...untouched] = lanes as Array<{ points: AutomationPoint[] }>;
  for (let row = 0; row <= 48; row++) {
    const before = oldStages(1 + 63 * interpolateAutomationValue(LANES[0].points, row)!);
    const now = newStages(knob.min + interpolateAutomationValue(stages.points, row)! * (knob.max - knob.min));
    expect(now, `row ${row}`).toBe(before);
  }
  expect(untouched).toEqual(LANES.slice(1));
}

describe('ZynAddSubFX of a song from before schema 38', () => {
  it('a saved project keeps its filter stages, chorus and lanes, and is converted once', () => {
    const project = song(37);
    migrateSavedProject(project as never, 37);
    expectConverted(project.instruments);
    expectLanes(project.automation);
    expect(project.schemaVersion).toBe(CURRENT_SCHEMA);
    const applied = savedSongToApply(structuredClone(project));
    expectConverted(applied.instruments);
    expectLanes(applied.extras?.automation);
  });

  it('so does a song file, and the file data is not written to', () => {
    const nested = { automation: { p: { 0: Object.fromEntries(LANES.map((l, i) => [`k${i}`, l])) } } };
    for (const lanes of [{ automation: LANES }, { automationCurves: LANES }, nested]) {
      const file = song(37, lanes);
      const applied = savedSongToApply(file);
      expectConverted(applied.instruments);
      const got = applied.extras?.automation as unknown;
      expectLanes(Array.isArray(got) ? got : Object.values((got as typeof nested.automation).p[0]));
      expect(file).toEqual(song(37, lanes));
    }
  });

  it('user presets and stamped instruments are converted once', async () => {
    const old = () => zyn({ subNumHarmonics: 8 });
    const expectStages = (instrument: object) => expect(stored(instrument)!.subNumHarmonics).toBe(56);
    const once = migrateUserPreset({ config: old(), schemaVersion: 37 });
    expectStages(once.config);
    expect(migrateUserPreset(once)).toBe(once);
    const read = readStampedInstrument({ ...stampInstrument(old()), schemaVersion: 37 });
    expectStages(read);
    expect(readStampedInstrument(stampInstrument(read))).toEqual(read);

    const preset = {
      id: 'a', name: 'a', category: 'User', synthType: 'ZynAddSubFX', tags: [], createdAt: 1, updatedAt: 1, config: old(), schemaVersion: 37,
    } as unknown as UserPreset;
    localStorage.setItem('devilbox-user-presets', JSON.stringify({ version: 9, state: { userPresets: [preset], rippedPresets: [], recentPresetIds: [] } }));
    for (let open = 0; open < 2; open++) {
      await usePresetStore.persist.rehydrate();
      expectStages(usePresetStore.getState().userPresets[0].config);
      usePresetStore.getState().addToRecent('a'); // any change writes the store
    }
  });
});
