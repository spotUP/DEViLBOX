/**
 * CZ-101 user patches: the CZ101 presets in usePresetStore (the one preset store). The sound itself lives in the
 * instrument (its `_cz101Tone` parameter travels inside saved songs); presets are filled from SysEx imports and from
 * instruments as they load, keyed by content (the 128 tone bytes, base64) so one sound is never listed twice.
 * Patches the retired useCz101UserPatchStore kept in localStorage move over once (migrations/cz101UserPatchesToPresets).
 */
import { useMemo } from 'react';
import { CZ101_TONE_NAME_PARAM, CZ101_TONE_PARAM, czToneFromBase64 } from '@engine/cz101/cz101Sysex';
import { cz101ToneConfig } from '@/lib/presetImport/cz101';
import { CZ101_LEGACY_STORE_KEY, readLegacyCz101Patches } from '@/lib/persistence/migrations/cz101UserPatchesToPresets';
import { usePresetStore, type UserPreset } from './usePresetStore';

export interface Cz101UserPatch {
  /** The preset id in usePresetStore. */
  id: string;
  name: string;
  /** The 128 tone bytes, base64. */
  tone: string;
}

const toneOf = (preset: UserPreset): string => {
  const tone = (preset.config.parameters as Record<string, unknown> | undefined)?.[CZ101_TONE_PARAM];
  return typeof tone === 'string' ? tone : '';
};

const patchesOf = (presets: UserPreset[]): Cz101UserPatch[] =>
  presets.filter((p) => p.synthType === 'CZ101' && toneOf(p) !== '').map((p) => ({ id: p.id, name: p.name, tone: toneOf(p) }));

/** Add sounds not already listed (by content); names of known sounds are kept. Unusable tones are skipped. */
export function addCz101Tones(entries: { name: string; tone: string }[], attribution: { originalFile?: string; format?: string } = {}): void {
  const known = new Set(patchesOf(usePresetStore.getState().userPresets).map((p) => p.tone));
  const fresh: Parameters<ReturnType<typeof usePresetStore.getState>['addImportedPresets']>[0] = [];
  for (const { name, tone } of entries) {
    if (known.has(tone)) continue;
    try { czToneFromBase64(tone); fresh.push({ name: name || 'CZ patch', synthType: 'CZ101', config: cz101ToneConfig(name || 'CZ patch', tone), attribution }); } catch { continue; }
    known.add(tone);
  }
  if (fresh.length > 0) usePresetStore.getState().addImportedPresets(fresh);
}

/** One-time move of the retired library's patches into the presets; the old key is removed afterwards. */
export function migrateLegacyCz101Patches(storage: Storage = localStorage): void {
  const legacy = readLegacyCz101Patches(storage);
  if (legacy.length > 0) addCz101Tones(legacy, { format: 'cz101-legacy-library' });
  try { storage.removeItem(CZ101_LEGACY_STORE_KEY); } catch { /* storage unavailable */ }
}

/** The CZ101 user patches now, newest last (outside React). */
export const listCz101Patches = (): Cz101UserPatch[] => patchesOf(usePresetStore.getState().userPresets);

/** The CZ101 user patches, newest last. */
export function useCz101UserPatches(): Cz101UserPatch[] {
  const presets = usePresetStore((state) => state.userPresets);
  return useMemo(() => patchesOf(presets), [presets]);
}

export const removeCz101Patch = (id: string): void => usePresetStore.getState().deletePreset(id);

/** Make sure a sound an instrument carries is listed (idempotent: by content). */
export function adoptCz101Tone(name: string, tone: string): void {
  addCz101Tones([{ name, tone }]);
}

/** List the patches that CZ-101 instruments carry (a song being loaded); skips anything that is not a usable tone. */
export function adoptCz101TonesFrom(instruments: { synthType?: string; parameters?: Record<string, unknown> }[]): void {
  const found: { name: string; tone: string }[] = [];
  for (const inst of instruments) {
    const tone = inst.parameters?.[CZ101_TONE_PARAM];
    if (inst.synthType !== 'CZ101' || typeof tone !== 'string' || tone === '') continue;
    const name = inst.parameters?.[CZ101_TONE_NAME_PARAM];
    found.push({ name: typeof name === 'string' && name ? name : 'CZ patch', tone });
  }
  addCz101Tones(found);
}

if (typeof localStorage !== 'undefined') migrateLegacyCz101Patches();
