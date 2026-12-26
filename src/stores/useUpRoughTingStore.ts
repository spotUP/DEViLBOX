/** The chosen pad of each Up Rough Ting instrument: the front chooses it, the MIDI knobs turn it. Not saved. */
import { create } from 'zustand';

interface UpRoughTingStore {
  /** 0..47 by instrument id; the group is pad / 12. */
  pads: Readonly<Record<number, number>>;
  choosePad: (instrumentId: number, pad: number) => void;
}

export const useUpRoughTingStore = create<UpRoughTingStore>((set) => ({
  pads: {},
  choosePad: (instrumentId, pad) => set((s) => ({ pads: { ...s.pads, [instrumentId]: pad } })),
}));
