/**
 * Which source is being given to knobs ("Assigning"), and which knobs show their own Add button and travel bar.
 * Screen state only: nothing here is saved. The macros, modulators and routes live on the instrument.
 */
import { create } from 'zustand';

interface ModulationAssignState {
  /** The source whose Add buttons are out, or null. */
  assigning: { instrumentId: number; sourceId: string } | null;
  /** `<instrument id>|<parameter>` of every knob on screen that carries its own bar; the panel lists the others. */
  shown: Record<string, number>;
  assign: (instrumentId: number, sourceId: string) => void;
  stopAssigning: () => void;
  show: (key: string, by: 1 | -1) => void;
}

export const shownKey = (instrumentId: number, parameter: string): string => `${instrumentId}|${parameter}`;

export const useModulationAssign = create<ModulationAssignState>((set) => ({
  assigning: null,
  shown: {},
  assign: (instrumentId, sourceId) => set({ assigning: { instrumentId, sourceId } }),
  stopAssigning: () => set({ assigning: null }),
  show: (key, by) => set((s) => {
    const { [key]: count = 0, ...rest } = s.shown;
    return { shown: count + by > 0 ? { ...rest, [key]: count + by } : rest };
  }),
}));
