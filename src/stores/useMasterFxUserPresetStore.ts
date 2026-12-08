/**
 * User master FX presets: the one source every master FX preset picker reads
 * (Master FX dialog, master effects panel, DJ FX quick presets, tracker channel
 * menu). Plain zustand over the pre-existing localStorage key and shape (a bare
 * JSON array), so no persist wrapper and no migration. Saves and deletes push
 * to the cloud; a write from another tab or the cloud merge calls `reload`.
 */
import { create } from 'zustand';
import type { EffectConfig } from '@typedefs/instrument';

export const MASTER_FX_USER_PRESETS_KEY = 'master-fx-user-presets';

export interface UserMasterFxPreset {
  name: string;
  effects: EffectConfig[];
  /** The make-up gain the chain was saved with, dB (absent in presets saved before 2026-10-08: none). */
  gainCompensationDb?: number;
}

/** Parses the stored JSON, keeping only entries with a name and an effects array. */
export function parseUserMasterFxPresets(raw: string | null): UserMasterFxPreset[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p: unknown): p is UserMasterFxPreset =>
        p !== null &&
        typeof p === 'object' &&
        typeof (p as UserMasterFxPreset).name === 'string' &&
        Array.isArray((p as UserMasterFxPreset).effects),
    );
  } catch {
    return [];
  }
}

function readStored(): UserMasterFxPreset[] {
  if (typeof localStorage === 'undefined') return [];
  return parseUserMasterFxPresets(localStorage.getItem(MASTER_FX_USER_PRESETS_KEY));
}

function syncToCloud(presets: UserMasterFxPreset[]): void {
  // Dynamic imports: useCloudSync imports this store for its merge reload.
  void Promise.all([import('@/lib/cloudSync'), import('@/hooks/useCloudSync')])
    .then(([{ pushToCloud }, { SYNC_KEYS }]) => pushToCloud(SYNC_KEYS.MASTER_FX_PRESETS, presets))
    .catch((err) => console.warn('FX preset cloud sync failed:', err));
}

interface MasterFxUserPresetStore {
  presets: UserMasterFxPreset[];
  /** Saves a copy of `effects` under `name`, replacing a preset of the same name. */
  savePreset: (name: string, effects: EffectConfig[], gainCompensationDb?: number) => void;
  deletePreset: (name: string) => void;
  /** Re-reads localStorage after a write that bypassed the store (other tab, cloud merge). */
  reload: () => void;
}

export const useMasterFxUserPresetStore = create<MasterFxUserPresetStore>()((set, get) => {
  const write = (presets: UserMasterFxPreset[]) => {
    localStorage.setItem(MASTER_FX_USER_PRESETS_KEY, JSON.stringify(presets));
    set({ presets });
    syncToCloud(presets);
  };
  return {
    presets: readStored(),
    savePreset: (name, effects, gainCompensationDb) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      write([
        ...get().presets.filter((p) => p.name !== trimmed),
        { name: trimmed, gainCompensationDb, effects: effects.map((fx) => ({ ...fx })) },
      ]);
    },
    deletePreset: (name) => write(get().presets.filter((p) => p.name !== name)),
    reload: () => set({ presets: readStored() }),
  };
});

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === MASTER_FX_USER_PRESETS_KEY) useMasterFxUserPresetStore.getState().reload();
  });
}
