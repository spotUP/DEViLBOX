/** The chosen pad of each Up Rough Ting instrument: the front chooses it, the MIDI knobs turn it. Not saved. */
import { create } from 'zustand';
import type { TingPreset } from '@engine/upRoughTing/upRoughTingPacks';

interface UpRoughTingStore {
  /** 0..47 by instrument id; the group is pad / 12. */
  pads: Readonly<Record<number, number>>;
  choosePad: (instrumentId: number, pad: number) => void;
  /** The voice presets the orange button walks, by instrument id: those of the opened pack, else our own four. */
  voicePresets: Readonly<Record<number, readonly TingPreset[]>>;
  setVoicePresets: (instrumentId: number, presets: readonly TingPreset[]) => void;
}

export const useUpRoughTingStore = create<UpRoughTingStore>((set) => ({
  pads: {},
  choosePad: (instrumentId, pad) => set((s) => ({ pads: { ...s.pads, [instrumentId]: pad } })),
  voicePresets: {},
  setVoicePresets: (instrumentId, presets) => set((s) => ({ voicePresets: { ...s.voicePresets, [instrumentId]: presets } })),
}));
