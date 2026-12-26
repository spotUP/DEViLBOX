/**
 * Preset Store - User Preset Management with LocalStorage persistence
 *
 * Supports:
 * - User preset save/load with LocalStorage
 * - NKS (.nksf) format import/export for NI hardware
 * - Batch operations for preset management
 */

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { persist } from 'zustand/middleware';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';
import {
  userPresetToNKSPreset,
  batchExportToNKS,
  batchImportNKSF,
} from '@/midi/performance/presetIntegration';
import { writeNKSF } from '@/midi/performance/NKSFileFormat';
import { pushToCloud } from '@/lib/cloudSync';
import { SYNC_KEYS } from '@/hooks/useCloudSync';
import { harvestNewPresets, presetFingerprint } from '@/lib/presets/harvestSongPresets';
import { presetRefusal, toPresetConfig } from '@/lib/presets/presetConfig';
import { readRippedPresets, writeRippedPresets } from '@/lib/presets/rippedPresetDB';
import { notify } from './useNotificationStore';
import { CURRENT_SCHEMA } from '@/lib/persistence/migrations';
import { migrateUserPresetsV3 } from '@/lib/persistence/migrations/userPresetsV3';
import { migrateUserPreset, migrateUserPresetsV4 } from '@/lib/persistence/migrations/userPresetsV4';

/** Cap on auto-harvested song presets (oldest evicted). */
const RIPPED_PRESET_CAP = 500;

/** True once the harvested presets are safely in the browser database; until then localStorage keeps them. */
let rippedInDatabase = false;

export type PresetCategory = 'Bass' | 'Lead' | 'Pad' | 'Drum' | 'FX' | 'User';

/** Who made a preset and where it came from; imported banks keep their credits. */
export interface PresetAttribution {
  author?: string;
  source?: string;
  licence?: string;
  originalFile?: string;
  /** The preset-import format id (src/lib/presetImport). */
  format?: string;
}

export interface UserPreset {
  id: string;
  name: string;
  category: PresetCategory;
  synthType: SynthType;
  tags: string[];
  createdAt: number;
  updatedAt: number;
  config: Omit<InstrumentConfig, 'id'>;
  /** Optional: cloud-synced and pre-v3 data may lack it. */
  origin?: 'user' | 'import' | 'ripped';
  attribution?: PresetAttribution;
  /** The schema (persistence/migrations CURRENT_SCHEMA) `config` was saved with; absent in presets from before schema 32. */
  schemaVersion?: number;
}

interface PresetStore {
  // State
  userPresets: UserPreset[];
  /** Auto-harvested synth presets ripped from loaded songs (separate from hand-saved). */
  rippedPresets: UserPreset[];
  recentPresetIds: string[]; // Last 10 used presets

  // Actions
  /** Returns the new id, or null when the preset could not be kept; the user has then been told why. */
  savePreset: (
    instrument: InstrumentConfig,
    name: string,
    category: PresetCategory,
    tags?: string[]
  ) => string | null;
  deletePreset: (presetId: string) => void;
  updatePreset: (
    presetId: string,
    updates: Partial<Pick<UserPreset, 'name' | 'category' | 'tags'>>
  ) => void;
  getPreset: (presetId: string) => UserPreset | undefined;
  getPresetsByCategory: (category: PresetCategory) => UserPreset[];
  getPresetsBySynthType: (synthType: SynthType) => UserPreset[];
  /** Harvest synth-voiced instruments from a loaded song into rippedPresets. Returns count added. */
  harvestFromSong: (instruments: InstrumentConfig[], sourceSong: string) => number;
  getRippedPresetsBySynthType: (synthType: SynthType) => UserPreset[];
  addToRecent: (presetId: string) => void;
  clearRecent: () => void;
  importPresets: (presets: UserPreset[]) => void;
  /** Presets parsed from preset files (src/lib/presetImport). Returns the new ids. */
  addImportedPresets: (presets: { name: string; synthType: SynthType; config: Partial<Omit<InstrumentConfig, 'id'>>; attribution: PresetAttribution }[]) => string[];
  exportPresets: () => UserPreset[];

  // NKS Integration
  exportPresetAsNKSF: (presetId: string) => void;
  exportAllPresetsAsNKSF: (author?: string) => void;
  importNKSFFiles: (files: File[]) => Promise<string[]>;
}

export const usePresetStore = create<PresetStore>()(
  persist(
    immer((set, get) => {
      /**
       * Adds presets, or nothing. The storage write runs inside `set`, after the state has changed: when the browser
       * storage is full it throws, and a preset left in the list would be gone after a reload and block every later write.
       */
      const addOrUndo = (add: (state: PresetStore) => void): void => {
        const { userPresets, rippedPresets } = get();
        try {
          set(add);
        } catch (error) {
          try { set({ userPresets, rippedPresets }); } catch { /* the stored text is still the one from before */ }
          throw error;
        }
      };
      return {
      // Initial state
      userPresets: [],
      rippedPresets: [],
      recentPresetIds: [],

      // Save current instrument as preset
      savePreset: (instrument, name, category, tags = []) => {
        const presetId = `preset-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
        const config = toPresetConfig(instrument);
        const refusal = presetRefusal(instrument.synthType, config);
        if (refusal) { notify.error(refusal); return null; }

        try { addOrUndo((state) => {
          const newPreset: UserPreset = {
            id: presetId,
            name,
            category,
            synthType: instrument.synthType,
            tags,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            origin: 'user',
            attribution: {},
            schemaVersion: CURRENT_SCHEMA,
            config,
          };
          state.userPresets.push(newPreset);
        }); } catch (error) {
          console.error('[Preset] Not saved:', error);
          notify.error('Preset not saved: the browser storage is full. Delete some presets and save again.');
          return null;
        }

        return presetId;
      },

      // Delete a user preset
      deletePreset: (presetId) =>
        set((state) => {
          const index = state.userPresets.findIndex((p) => p.id === presetId);
          if (index !== -1) {
            state.userPresets.splice(index, 1);
          }
          // Also remove from recent
          const recentIndex = state.recentPresetIds.indexOf(presetId);
          if (recentIndex !== -1) {
            state.recentPresetIds.splice(recentIndex, 1);
          }
        }),

      // Update preset metadata
      updatePreset: (presetId, updates) =>
        set((state) => {
          const preset = state.userPresets.find((p) => p.id === presetId);
          if (preset) {
            Object.assign(preset, updates);
            preset.updatedAt = Date.now();
          }
        }),

      // Get a specific preset
      getPreset: (presetId) => {
        return get().userPresets.find((p) => p.id === presetId);
      },

      // Get presets by category
      getPresetsByCategory: (category) => {
        return get().userPresets.filter((p) => p.category === category);
      },

      // Get presets by synth type
      getPresetsBySynthType: (synthType) => {
        return get().userPresets.filter((p) => p.synthType === synthType);
      },

      // Harvest synth-voiced instruments from a loaded song into rippedPresets.
      // Automatic (called at song load) — dedupes against existing ripped presets
      // by voice fingerprint and caps the total.
      harvestFromSong: (instruments, sourceSong) => {
        const existing = get().rippedPresets;
        const fingerprints = new Set(existing.map((p) => presetFingerprint(p.config)));
        const additions = harvestNewPresets(instruments, sourceSong, fingerprints, Date.now());
        if (additions.length === 0) return 0;
        const added = additions.map((p) => ({ ...p, schemaVersion: CURRENT_SCHEMA }));
        const all = [...existing, ...added];
        const evicted = all.splice(0, Math.max(0, all.length - RIPPED_PRESET_CAP));
        addOrUndo((state) => { state.rippedPresets = all; });
        if (rippedInDatabase) {
          writeRippedPresets(added, evicted).catch((error) => console.error('[Preset] Song presets not stored:', error));
        }
        return additions.length;
      },

      // Get harvested song presets by synth type (for the preset dropdown)
      getRippedPresetsBySynthType: (synthType) => {
        return get().rippedPresets.filter((p) => p.synthType === synthType);
      },

      // Track recently used presets
      addToRecent: (presetId) =>
        set((state) => {
          // Remove if already in list
          const existingIndex = state.recentPresetIds.indexOf(presetId);
          if (existingIndex !== -1) {
            state.recentPresetIds.splice(existingIndex, 1);
          }
          // Add to front
          state.recentPresetIds.unshift(presetId);
          // Keep only last 10
          if (state.recentPresetIds.length > 10) {
            state.recentPresetIds.pop();
          }
        }),

      // Clear recent history
      clearRecent: () =>
        set((state) => {
          state.recentPresetIds = [];
        }),

      // Import presets (for file loading)
      importPresets: (presets) =>
        addOrUndo((state) => {
          presets.map(migrateUserPreset).forEach((preset) => {
            // Check for duplicate IDs
            const existingIndex = state.userPresets.findIndex((p) => p.id === preset.id);
            if (existingIndex !== -1) {
              // Update existing
              state.userPresets[existingIndex] = preset;
            } else {
              // Add new
              state.userPresets.push(preset);
            }
          });
        }),

      addImportedPresets: (presets) => {
        const now = Date.now();
        const added: UserPreset[] = presets.map((p) => ({
          id: `preset-${now}-${Math.random().toString(36).slice(2, 11)}`,
          name: p.name,
          category: 'User',
          synthType: p.synthType,
          tags: ['imported'],
          createdAt: now,
          updatedAt: now,
          config: { name: p.name, type: 'synth', ...p.config, synthType: p.synthType } as Omit<InstrumentConfig, 'id'>,
          origin: 'import',
          attribution: p.attribution,
          schemaVersion: CURRENT_SCHEMA,
        }));
        addOrUndo((state) => { state.userPresets.push(...added); });
        return added.map((p) => p.id);
      },

      // Export all user presets
      exportPresets: () => {
        return get().userPresets;
      },

      // NKS Integration: Export single preset as .nksf
      exportPresetAsNKSF: (presetId: string) => {
        const preset = get().getPreset(presetId);
        if (!preset) {
          console.warn('[Preset] Preset not found:', presetId);
          return;
        }

        try {
          const nksPreset = userPresetToNKSPreset(preset);
          const buffer = writeNKSF(nksPreset);

          const blob = new Blob([buffer], { type: 'application/octet-stream' });
          const url = URL.createObjectURL(blob);

          const a = document.createElement('a');
          a.href = url;
          a.download = `${preset.name}.nksf`;
          a.click();

          URL.revokeObjectURL(url);
          console.log('[Preset] Exported as NKSF:', preset.name);
        } catch (error) {
          console.error('[Preset] Failed to export as NKSF:', error);
        }
      },

      // NKS Integration: Batch export all presets as .nksf
      exportAllPresetsAsNKSF: (author?: string) => {
        const presets = get().userPresets;
        if (presets.length === 0) {
          console.warn('[Preset] No presets to export');
          return;
        }

        try {
          const exports = batchExportToNKS(presets, author);

          // Download each file with a small delay to avoid browser blocking
          exports.forEach((exp, index) => {
            setTimeout(() => {
              const blob = new Blob([exp.buffer], { type: 'application/octet-stream' });
              const url = URL.createObjectURL(blob);

              const a = document.createElement('a');
              a.href = url;
              a.download = exp.filename;
              a.click();

              URL.revokeObjectURL(url);
            }, index * 100);
          });

          console.log('[Preset] Exported', exports.length, 'presets as NKSF');
        } catch (error) {
          console.error('[Preset] Failed to batch export NKSF:', error);
        }
      },

      // NKS Integration: Import .nksf files as user presets
      importNKSFFiles: async (files: File[]): Promise<string[]> => {
        const importedIds: string[] = [];

        try {
          const importedPresets = await batchImportNKSF(files);

          for (const presetData of importedPresets) {
            const presetId = `preset-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

            addOrUndo((state) => {
              const newPreset: UserPreset = {
                id: presetId,
                ...presetData,
                createdAt: Date.now(),
                updatedAt: Date.now(),
                schemaVersion: CURRENT_SCHEMA,
              };
              state.userPresets.push(newPreset);
            });

            importedIds.push(presetId);
          }

          console.log('[Preset] Imported', importedIds.length, 'presets from NKSF files');
        } catch (error) {
          console.error('[Preset] Failed to import NKSF files:', error);
        }

        return importedIds;
      },
      };
    }),
    {
      name: 'devilbox-user-presets',
      version: 11,
      partialize: ({ userPresets, rippedPresets, recentPresetIds }) => (
        rippedInDatabase ? { userPresets, recentPresetIds } : { userPresets, rippedPresets, recentPresetIds }
      ),
      // v1 -> v2: drop auto-harvested rips of the retired hand-typed TMS5220
      // factory presets. Songs saved while those presets existed re-harvested
      // them ("TMS Whisper" was flat silent, "TMS Deep Drone" carried stale
      // parameters), and they shadowed the real preset list in the dropdown.
      migrate: (persisted: unknown, version: number) => {
        const state = persisted as { rippedPresets?: UserPreset[] } | undefined;
        if (version < 2 && state?.rippedPresets) {
          const retired = new Set([
            'TMS Spell It', 'TMS Robot Voice', 'TMS Bright Chirp',
            'TMS Deep Drone', 'TMS TI99 Mode', 'TMS Whisper',
          ]);
          state.rippedPresets = state.rippedPresets.filter(
            (p) => !(p.synthType === 'MAMETMS5220'
              && retired.has(p.name.replace(/ \([^)]*\)$/, ''))),
          );
        }
        if (version < 3) migrateUserPresetsV3(state);
        return version < 11 ? migrateUserPresetsV4(state) : state;
      },
    }
  )
);

/**
 * Opens the harvested presets from the browser database, and moves those still in localStorage there. localStorage gives
 * them up only after the database has them; when the database cannot be used they stay where they are.
 */
export async function loadRippedPresets(): Promise<void> {
  if (rippedInDatabase || typeof indexedDB === 'undefined') return;
  try {
    const stored = (await readRippedPresets()).map(migrateUserPreset);
    const held = () => usePresetStore.getState().rippedPresets;
    const known = new Set(held().length > 0 ? stored.map((p) => presetFingerprint(p.config)) : []);
    const written = new Set<UserPreset>();
    // A song loaded during a write adds more presets, so look again until nothing is left.
    for (;;) {
      const left = held().filter((p) => !written.has(p) && !known.has(presetFingerprint(p.config)));
      if (left.length === 0) break;
      await writeRippedPresets(left);
      for (const preset of left) written.add(preset);
    }
    rippedInDatabase = true;
    usePresetStore.setState({ rippedPresets: [...stored, ...written] });
  } catch (error) {
    console.error('[Preset] Song presets stay in the page storage:', error);
  }
}
void loadRippedPresets();

// ── Cloud sync: push presets to server on any mutation (debounced) ────────────

let presetSyncTimer: ReturnType<typeof setTimeout> | null = null;

usePresetStore.subscribe((state, prevState) => {
  if (state.userPresets !== prevState.userPresets) {
    if (presetSyncTimer) clearTimeout(presetSyncTimer);
    presetSyncTimer = setTimeout(() => {
      pushToCloud(SYNC_KEYS.INSTRUMENT_PRESETS, state.userPresets).catch(() => {});
    }, 2000);
  }
});
