/**
 * User presets v3 to v4: ZynAddSubFX volumes from before schema 32 (migrateZynVolumes) are converted once.
 *
 * The schema is stamped on each preset, not only on the store: presets also arrive one by one from a JSON file and from
 * the account, where a list can hold old and new ones side by side.
 */
import { CURRENT_SCHEMA, migrateStoredInstrument } from './index';

interface PresetLike { config: object; schemaVersion?: number }

/** The preset at today's schema. One already at schema 32 or later, also from a newer app, is returned as it is. */
export function migrateUserPreset<P extends PresetLike>(preset: P): P {
  if ((preset.schemaVersion ?? 0) >= 32) return preset;
  return { ...preset, config: migrateStoredInstrument(preset.config, preset.schemaVersion), schemaVersion: CURRENT_SCHEMA };
}

export function migrateUserPresetsV4<T extends { userPresets?: PresetLike[]; rippedPresets?: PresetLike[] } | undefined>(state: T): T {
  if (!state) return state;
  if (state.userPresets) state.userPresets = state.userPresets.map(migrateUserPreset);
  if (state.rippedPresets) state.rippedPresets = state.rippedPresets.map(migrateUserPreset);
  return state;
}
