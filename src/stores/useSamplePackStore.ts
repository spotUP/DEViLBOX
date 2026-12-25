/**
 * Sample Pack Store - Management for factory and user-uploaded sample packs
 */

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { SamplePack } from '@typedefs/samplePack';
import { SAMPLE_PACKS as FACTORY_PACKS } from '@constants/samplePacks';
import { ST_DISK_INDEX_URL, buildStDiskPacks, type StDiskIndex } from '@constants/stDiskPacks';
import { normalizeUrl } from '@utils/urlUtils';
import { loadSamplePackFromZip, loadSamplePackFromDirectory } from '@lib/audio/SamplePackLoader';

interface SamplePackStore {
  // State
  userPacks: SamplePack[];
  /** The SoundTracker disks that do not ship with the app; empty until loadStDisks */
  stDiskPacks: SamplePack[];
  
  // Actions
  /** Read the list of SoundTracker disks, once. Rejects when the list cannot be read. */
  loadStDisks: () => Promise<void>;
  uploadZip: (file: File) => Promise<SamplePack>;
  uploadDirectory: (files: FileList) => Promise<SamplePack>;
  removeUserPack: (id: string) => void;
  clearUserPacks: () => void;
}

export const useSamplePackStore = create<SamplePackStore>()(
  immer((set, get) => ({
    // Initial state
    userPacks: [],
    stDiskPacks: [],

    // Actions
    loadStDisks: async () => {
      if (get().stDiskPacks.length > 0) return;
      const response = await fetch(normalizeUrl(ST_DISK_INDEX_URL));
      if (!response.ok) throw new Error(`Failed to fetch the sample disk list: ${response.status}`);
      const packs = buildStDiskPacks(await response.json() as StDiskIndex)
        .filter((pack) => !FACTORY_PACKS.some((shipped) => shipped.id === pack.id));
      set((state) => {
        state.stDiskPacks = packs;
      });
    },

    uploadZip: async (file: File) => {
      console.log(`[SamplePackStore] uploadZip starting: ${file.name}`);
      try {
        const pack = await loadSamplePackFromZip(file);
        console.log(`[SamplePackStore] ZIP loaded, adding pack: ${pack.name} (${pack.sampleCount} samples)`);
        
        set((state) => {
          state.userPacks.push(pack);
        });
        return pack;
      } catch (error) {
        console.error('[SamplePackStore] Failed to upload ZIP:', error);
        throw error;
      }
    },

    uploadDirectory: async (files: FileList) => {
      console.log(`[SamplePackStore] uploadDirectory starting: ${files.length} files`);
      try {
        const pack = await loadSamplePackFromDirectory(files);
        console.log(`[SamplePackStore] Directory loaded, adding pack: ${pack.name} (${pack.sampleCount} samples)`);
        
        set((state) => {
          state.userPacks.push(pack);
        });
        return pack;
      } catch (error) {
        console.error('[SamplePackStore] Failed to upload directory:', error);
        throw error;
      }
    },

    removeUserPack: (id: string) => {
      set((state) => {
        state.userPacks = state.userPacks.filter((p) => p.id !== id);
      });
    },

    clearUserPacks: () => {
      set((state) => {
        state.userPacks = [];
      });
    },
  }))
);

/**
 * Derived selector for all sample packs: factory, user, then the SoundTracker disks in one run
 * Use this in components to get the combined list
 */
export const useAllSamplePacks = () => {
  const userPacks = useSamplePackStore((state) => state.userPacks);
  const stDiskPacks = useSamplePackStore((state) => state.stDiskPacks);
  return [
    ...FACTORY_PACKS.filter((pack) => !pack.onDemand),
    ...userPacks,
    ...FACTORY_PACKS.filter((pack) => pack.onDemand),
    ...stDiskPacks,
  ];
};
