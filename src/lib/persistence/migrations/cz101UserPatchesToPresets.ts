/**
 * CZ-101 user patch library to the user presets (PRESET-IMPORT-CZ-STORE).
 *
 * The retired store `useCz101UserPatchStore` kept imported Casio patches in localStorage under
 * 'devilbox-cz101-user-patches' ({ state: { patches: [{ id, name, tone | patch }] }, version 1 or 2 }).
 * Each patch becomes a CZ101 preset in usePresetStore, once; the old key is then removed.
 * v1 entries stored the decoded patch instead of the tone bytes and are re-encoded.
 */
import { czToneFromPatch, czToneToBase64 } from '@engine/cz101/cz101Sysex';
import type { CZPatch } from '@engine/cz101/cz101Types';

export const CZ101_LEGACY_STORE_KEY = 'devilbox-cz101-user-patches';

/** Legacy patches as { name, tone } with v1 entries re-encoded; unusable entries are dropped. */
export function readLegacyCz101Patches(storage: Pick<Storage, 'getItem'>): { name: string; tone: string }[] {
  let raw: string | null;
  try { raw = storage.getItem(CZ101_LEGACY_STORE_KEY); } catch { return []; }
  if (!raw) return [];
  try {
    const entries = (JSON.parse(raw) as { state?: { patches?: { name?: string; tone?: string; patch?: CZPatch }[] } }).state?.patches ?? [];
    return entries.flatMap((entry) => {
      try {
        const tone = typeof entry.tone === 'string' ? entry.tone : czToneToBase64(czToneFromPatch(entry.patch!));
        return [{ name: entry.name || 'CZ patch', tone }];
      } catch { return []; }
    });
  } catch { return []; }
}
