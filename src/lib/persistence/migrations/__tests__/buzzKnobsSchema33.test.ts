/**
 * An old song with Buzz machines sounds as it was saved: Makk M3, Jeskola Noise and CyanPhase DTMF ignored their stored
 * knob values before schema 33, all other machines and the Buzz effects used them as they are.
 */
import { describe, expect, it } from 'vitest';
import { savedSongToApply, type SavedSongFields } from '@/lib/song/savedSong';
import { CURRENT_SCHEMA, migrateSavedProject } from '../index';
import { migrateUserPreset } from '../userPresetsV4';

const buzz = (id: number, synthType: string, machineType: string, parameters: object) =>
  ({ id, name: machineType, type: 'synth', synthType, effects: [], volume: -8, pan: 0, buzzmachine: { machineType, parameters } });
const DELAY = { id: 'd', category: 'buzzmachine', type: 'BuzzDelay', enabled: true, wet: 50, parameters: { 0: 0, 1: 8, 2: 128, 3: 64 } };
const song = (schemaVersion?: number) => structuredClone({
  ...(schemaVersion === undefined ? {} : { schemaVersion }),
  metadata: { name: 'old' }, bpm: 125, patterns: [], patternOrder: [], masterEffects: [DELAY],
  instruments: [
    buzz(1, 'BuzzM3', 'MakkM3', { 0: 64, 20: 5 }), buzz(2, 'BuzzNoise', 'JeskolaNoise', { 0: 1, 3: 4000 }),
    buzz(3, 'BuzzDTMF', 'CyanPhaseDTMF', { 1: 40, 2: 3 }), buzz(4, 'BuzzM4', 'MakkM4', { 0: 50 }),
    { id: 5, name: 'bare', type: 'synth', synthType: 'BuzzNoise', effects: [], volume: -8, pan: 0 },
  ],
}) as unknown as SavedSongFields;
const NOISE = { 0: 50, 1: 500, 2: 300, 3: 2048 };
const PLAYED = [{}, NOISE, { 1: 100, 2: 0 }, { 0: 50 }, NOISE];
const knobs = (instruments: object[]) => instruments.map((i) => (i as { buzzmachine?: { parameters: object } }).buzzmachine?.parameters);

describe('Buzz knobs of a song from before schema 33', () => {
  it('a saved project gets the values that were played', () => {
    expect(CURRENT_SCHEMA).toBeGreaterThanOrEqual(33);
    const project = song(32);
    migrateSavedProject(project as never, 32);
    expect(knobs(project.instruments)).toEqual(PLAYED);
    expect(project.masterEffects).toEqual([DELAY]);
  });

  it('so does a song file, with or without a schema, and the file data is not written to', () => {
    for (const version of [undefined, 32]) {
      const file = song(version);
      const applied = savedSongToApply(file);
      expect(knobs(applied.instruments)).toEqual(PLAYED);
      expect(file).toEqual(song(version));
    }
  });

  it('a song of today keeps its knobs', () => {
    expect(knobs(savedSongToApply(song(CURRENT_SCHEMA)).instruments)).toEqual(knobs(song().instruments));
  });

  it('a user preset is converted once', () => {
    const { id: _id, ...config } = buzz(1, 'BuzzNoise', 'JeskolaNoise', { 0: 1 });
    void _id;
    const once = migrateUserPreset({ config, schemaVersion: 32 });
    expect(knobs([once.config])).toEqual([NOISE]);
    const edited = { ...once, config };
    expect(migrateUserPreset(edited)).toBe(edited);
  });
});
