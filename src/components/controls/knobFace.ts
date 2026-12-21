/**
 * knobFace: an optional drawn face laid over the shared Knob.
 *
 * A look (today only the development-only silver look) registers one face component. A panel that wants its knobs
 * drawn by the look puts `useKnobFace()` into `KnobFaceContext`; every Knob below it then renders the face over its
 * own drawing. The Knob stays the control: pointer, keyboard, MIDI and store wiring are untouched, the face is
 * `pointer-events: none`. With no face registered the context holds null and the Knob renders exactly as before.
 */
import { createContext, useSyncExternalStore, type FC, type MutableRefObject } from 'react';

export interface KnobFaceProps {
  /** Side of the Knob body in CSS pixels. */
  px: number;
  /** Value 0..1 at render time. */
  norm: number;
  /** The face stores its imperative writer here; the Knob calls it on the MIDI fast path, with no React render. */
  writer: MutableRefObject<((norm: number) => void) | null>;
}
export type KnobFace = FC<KnobFaceProps>;

let face: KnobFace | null = null;
const listeners = new Set<() => void>();

/** Register the face of the active look, or null to go back to the plain Knob drawing. */
export function setKnobFace(next: KnobFace | null): void {
  if (next === face) return;
  face = next;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The registered face, for code outside React. */
export const getKnobFace = (): KnobFace | null => face;

/** The registered face, live. */
export const useKnobFace = (): KnobFace | null => useSyncExternalStore(subscribe, () => face);

/** Set by a panel that takes the look's face for its knobs. */
export const KnobFaceContext = createContext<KnobFace | null>(null);
