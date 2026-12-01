/**
 * User presets v2 to v3 (PRESET-IMPORT-REGISTRY).
 *
 * v3 gives every preset an origin (saved by the user, imported from a preset file, or ripped from a song) and an
 * attribution (author, source, licence, original file), so imported banks keep their credits. v2 presets were all
 * saved by hand or ripped, so the migration labels them by the list they sit in and gives them an empty attribution.
 */
interface PresetLike { origin?: string; attribution?: object }
interface PresetStateLike { userPresets?: PresetLike[]; rippedPresets?: PresetLike[] }

export function migrateUserPresetsV3<T extends PresetStateLike | undefined>(state: T): T {
  if (!state) return state;
  for (const preset of state.userPresets ?? []) { preset.origin ??= 'user'; preset.attribution ??= {}; }
  for (const preset of state.rippedPresets ?? []) { preset.origin ??= 'ripped'; preset.attribution ??= {}; }
  return state;
}
