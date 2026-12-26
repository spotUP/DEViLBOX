/**
 * State of the X/Y effect pad: the four slots in playing order, Space, the target, Hold, the pad key and
 * the saved sets. Slots, Space, target, key and sets are kept between sessions; Hold and the touch are not.
 * The sound follows this store through src/engine/xypad/padSession.ts.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { PAD_BANK_COUNT, type PadBankState, type PadSlot } from '../lib/xypad/padPrograms';

/** `master`, `channel:<index from 0>` or `deck:<A|B|C>`. */
export type PadTarget = string;

/** `space` is missing in a set saved before the pad had Space: loading it leaves Space as it is. */
export interface PadSet { name: string; slots: PadSlot[]; space?: number }

/** Space of a new pad, 0..1. */
export const DEFAULT_PAD_SPACE = 0.9;

const slot = (program: string, on = true): PadSlot => ({ on, program, depth: 1, axes: 'normal' });

export const DEFAULT_PAD_SLOTS: PadSlot[] = [slot('stutter'), slot('lowPass'), slot('dubEcho', false), slot('grainCloud', false)];

export const DEFAULT_PAD_SETS: PadSet[] = [
  { name: 'Dub wreck', slots: [slot('lowPass'), slot('tapeDirt'), slot('dubEcho'), slot('springReverb')] },
  { name: 'Glitch break', slots: [slot('stutter'), slot('bitCrusher'), slot('reverse', false), slot('tapeStop', false)] },
  { name: 'Cloud wash', slots: [slot('grainCloud'), slot('springReverb'), slot('frequencyShifter', false), slot('lowPass', false)] },
];

export const DEFAULT_PAD_KEY = '\u00a7';

/** One sample bank as the strip shows it. `state` is what the pad's sound reports. */
export interface PadBank { state: PadBankState; loop: boolean; level: number }

interface XyPadState {
  /** The bar is shown and the pad sits in the target's sound. */
  open: boolean;
  slots: PadSlot[];
  /** 0..1: how much of the shared echo and reverb lies behind the slots. 0 is the bare effects. */
  space: number;
  target: PadTarget;
  hold: boolean;
  padKey: string;
  sets: PadSet[];
  /** Where the pad is touched now (x left to right, y bottom to top, 0..1), or null. */
  touch: { x: number; y: number } | null;
  /** A key, pointer or MIDI button is down now. */
  pressed: boolean;
  /** The touch-screen layer ("Touch pad" button). */
  layer: boolean;
  error: string | null;
  /** The sample banks. Their sound lives in the audio engine for this session only: it is in no song and no saved set. */
  banks: PadBank[];
  setBank(index: number, patch: Partial<Pick<PadBank, 'loop' | 'level'>>): void;
  /** From the pad's sound: what each bank does now. */
  setBankStates(states: PadBankState[]): void;
  setOpen(open: boolean): void;
  setSlot(index: number, patch: Partial<PadSlot>): void;
  moveSlot(from: number, to: number): void;
  setSpace(space: number): void;
  setTarget(target: PadTarget): void;
  setHold(hold: boolean): void;
  setPadKey(key: string): void;
  saveSet(name: string): void;
  loadSet(name: string): void;
  setLayer(layer: boolean): void;
  setError(error: string | null): void;
  /** Down, or a move while down. */
  touchAt(x: number, y: number): void;
  /** The pointer, key or button let go. With Hold on the position stays. */
  letGo(): void;
  /** Back to dry whatever Hold says, the touch layer closed. */
  endTouch(): void;
}

export const useXyPadStore = create<XyPadState>()(
  persist(
    (set, get) => ({
      open: false,
      slots: DEFAULT_PAD_SLOTS,
      space: DEFAULT_PAD_SPACE,
      target: 'master',
      hold: false,
      padKey: DEFAULT_PAD_KEY,
      sets: DEFAULT_PAD_SETS,
      touch: null,
      pressed: false,
      layer: false,
      error: null,
      banks: Array.from({ length: PAD_BANK_COUNT }, (): PadBank => ({ state: 'empty', loop: true, level: 1 })),
      setBank: (index, patch) => set({ banks: get().banks.map((b, i) => (i === index ? { ...b, ...patch } : b)) }),
      setBankStates: (states) => {
        if (get().banks.some((b, i) => states[i] && b.state !== states[i])) set({ banks: get().banks.map((b, i) => ({ ...b, state: states[i] ?? b.state })) });
      },
      setOpen: (open) => set(open ? { open, error: null } : { open, hold: false, touch: null, pressed: false, layer: false }),
      setSlot: (index, patch) => set({ slots: get().slots.map((s, i) => (i === index ? { ...s, ...patch } : s)) }),
      moveSlot: (from, to) => {
        const slots = [...get().slots];
        if (from === to || !slots[from] || !slots[to]) return;
        slots.splice(to, 0, ...slots.splice(from, 1));
        set({ slots });
      },
      setSpace: (space) => set({ space: Math.min(1, Math.max(0, space)) }),
      setTarget: (target) => set({ target, hold: false, touch: null, pressed: false }),
      // Hold off while nothing is pressed ends the effect; while pressed it plays on until let go.
      setHold: (hold) => set(hold || get().pressed ? { hold } : { hold, touch: null }),
      // One symbol: letters and digits are note and hex entry, and the top left key (`) is taken
      // by FastTracker 2 edit step, OctaMED and the DJ view.
      setPadKey: (key) => { if (/^[^\p{L}\p{N}\s`]$/u.test(key)) set({ padKey: key }); },
      saveSet: (name) => {
        const clean = name.trim();
        if (!clean) return;
        const saved = { name: clean, slots: get().slots.map((s) => ({ ...s })), space: get().space };
        set({ sets: [...get().sets.filter((s) => s.name !== clean), saved] });
      },
      loadSet: (name) => {
        const found = get().sets.find((s) => s.name === name);
        if (found) set({ slots: found.slots.map((s) => ({ ...s })), space: found.space ?? get().space });
      },
      setLayer: (layer) => set(layer ? { layer } : { layer, pressed: false, touch: get().hold ? get().touch : null }),
      setError: (error) => set({ error }),
      touchAt: (x, y) => set({ pressed: true, touch: { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) } }),
      letGo: () => set(get().hold ? { pressed: false } : { pressed: false, touch: null }),
      endTouch: () => set({ touch: null, pressed: false, hold: false, layer: false }),
    }),
    {
      name: 'devilbox-xypad-v1',
      version: 2,
      // Version 1 had Space 0.6 as its default: where it was left there it follows the new one.
      migrate: (raw, version) => {
        const saved = raw as Pick<XyPadState, 'slots' | 'space' | 'target' | 'padKey' | 'sets'>;
        if (version >= 2) return saved;
        const lift = <T extends { space?: number }>(s: T): T => (s.space === 0.6 ? { ...s, space: DEFAULT_PAD_SPACE } : s);
        return { ...lift(saved), ...(saved.sets && { sets: saved.sets.map(lift) }) };
      },
      // Saved before Space existed: the key is missing and the default above stands.
      partialize: ({ slots, space, target, padKey, sets }) => ({ slots, space, target, padKey, sets }),
    },
  ),
);
