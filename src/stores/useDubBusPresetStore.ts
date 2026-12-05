/**
 * User Dub Bus presets: the whole bus sound saved under a name. Same
 * zustand-persist pattern as the synth presets in usePresetStore.ts, its own
 * key so a bus preset never mixes into the instrument preset lists.
 * Schema version 1; a breaking change bumps `version` and adds `migrate`.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DubBusSound } from '@/constants/dubBusPresets';

export interface UserDubBusPreset {
  id: string;
  name: string;
  createdAt: number;
  settings: DubBusSound;
}

interface DubBusPresetStore {
  userPresets: UserDubBusPreset[];
  /** Saves a copy of `settings`; returns the new preset's id. */
  savePreset: (name: string, settings: DubBusSound) => string;
  deletePreset: (id: string) => void;
}

export const useDubBusPresetStore = create<DubBusPresetStore>()(
  persist(
    (set) => ({
      userPresets: [],
      savePreset: (name, settings) => {
        const id = `dubbus-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const preset: UserDubBusPreset = { id, name: name.trim(), createdAt: Date.now(), settings: { ...settings } };
        set((state) => ({ userPresets: [...state.userPresets, preset] }));
        return id;
      },
      deletePreset: (id) => set((state) => ({ userPresets: state.userPresets.filter((p) => p.id !== id) })),
    }),
    { name: 'devilbox-dub-bus-presets', version: 1 },
  ),
);
