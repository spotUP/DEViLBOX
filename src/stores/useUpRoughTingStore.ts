/** The chosen pad of each Up Rough Ting instrument: the front chooses it, the MIDI knobs turn it. Not saved. */
import { create } from 'zustand';
import { refitTingPack, type OpenTingPack } from '@engine/upRoughTing/upRoughTingKit';
import type { TingPreset } from '@engine/upRoughTing/upRoughTingPacks';
import { useInstrumentStore } from './useInstrumentStore';

interface UpRoughTingStore {
  /** 0..47 by instrument id; the group is pad / 12. */
  pads: Readonly<Record<number, number>>;
  choosePad: (instrumentId: number, pad: number) => void;
  /** The voice presets the orange button walks, by instrument id: those of the opened pack, else our own four. */
  voicePresets: Readonly<Record<number, readonly TingPreset[]>>;
  setVoicePresets: (instrumentId: number, presets: readonly TingPreset[]) => void;
  /** The pack opened on an instrument, by instrument id. It stays open while the instrument lives, so the sound list keeps its sounds when the panel closes. */
  packs: Readonly<Record<number, OpenTingPack>>;
  setPack: (instrumentId: number, pack: OpenTingPack) => void;
}

export const useUpRoughTingStore = create<UpRoughTingStore>((set) => ({
  pads: {},
  choosePad: (instrumentId, pad) => set((s) => ({ pads: { ...s.pads, [instrumentId]: pad } })),
  voicePresets: {},
  setVoicePresets: (instrumentId, presets) => set((s) => ({ voicePresets: { ...s.voicePresets, [instrumentId]: presets } })),
  packs: {},
  setPack: (instrumentId, pack) => set((s) => ({ packs: { ...s.packs, [instrumentId]: pack } })),
}));

// A deleted instrument closes its pack.
// shortcut: goes by the id, so after "remove and renumber" a pack can stay with the id of another instrument; key it to the instrument when ids get stable
useInstrumentStore.subscribe((state, before) => {
  const { packs, setPack } = useUpRoughTingStore.getState();
  // Undo and Redo put a kit back whose numbers the open pack may have given to other sounds
  for (const id of Object.keys(packs).map(Number)) {
    const [now, old] = [state, before].map((s) => s.instruments.find((i) => i.id === id)?.upRoughTing);
    if (!now || now.sounds === old?.sounds) continue;
    const fitting = refitTingPack(now, packs[id]);
    if (fitting !== packs[id]) setPack(id, fitting);
  }
  const gone = Object.keys(packs).map(Number).filter((id) => !state.instruments.some((i) => i.id === id));
  if (!gone.length) return;
  for (const id of gone) packs[id].pack.close();
  useUpRoughTingStore.setState({ packs: Object.fromEntries(Object.entries(packs).filter(([id]) => !gone.includes(Number(id)))) });
});
