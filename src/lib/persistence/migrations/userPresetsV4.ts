/**
 * User presets v3 to v12: ZynAddSubFX volumes from before schema 32 (migrateZynVolumes), Buzz knobs from before schema 33
 * (migrateBuzzKnobs), the KS0164 release from before schema 34 (migrateKs0164Release), the VL-Tone tempo from before
 * schema 35 (migrateVl1Tempo), the ZSG-2 attack and release from before schema 36 (migrateZsg2Envelope), the Apple Sound Chip
 * envelope from before schema 37 (migrateAscEnvelope), the ZynAddSubFX filter stages and chorus from before schema 38
 * (migrateZynStagesAndChorus), the Wavetable volume from before schema 39 (migrateWavetableVolume) and the VL-Tone Tune from
 * before schema 41 (migrateVl1Tune) are converted once.
 *
 * The schema is stamped on each preset, not only on the store: presets also arrive one by one from a JSON file and from
 * the account, where a list can hold old and new ones side by side.
 */
import { CURRENT_SCHEMA, migrateStoredInstrument } from './index';

interface PresetLike { config: object; schemaVersion?: number }

/** The preset at today's schema. One already at that schema or later, also from a newer app, is returned as it is. */
export function migrateUserPreset<P extends PresetLike>(preset: P): P {
  if ((preset.schemaVersion ?? 0) >= CURRENT_SCHEMA) return preset;
  return { ...preset, config: migrateStoredInstrument(preset.config, preset.schemaVersion), schemaVersion: CURRENT_SCHEMA };
}

export function migrateUserPresetsV4<T extends { userPresets?: PresetLike[]; rippedPresets?: PresetLike[] } | undefined>(state: T): T {
  if (!state) return state;
  if (state.userPresets) state.userPresets = state.userPresets.map(migrateUserPreset);
  if (state.rippedPresets) state.rippedPresets = state.rippedPresets.map(migrateUserPreset);
  return state;
}
