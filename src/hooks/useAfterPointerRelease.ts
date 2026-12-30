/**
 * A part of the page that may not appear under a held pointer.
 *
 * `wanted` going true is passed on only once no mouse button or finger is held; going false is
 * passed on at once. A new Odin2 gets its Modulators panel with the first value a knob stores, that
 * is in the middle of the drag that turns the knob, and the editor slid 55 px away under the
 * finger (2026-12-30). The panel now comes at the release.
 */
import { useState, useSyncExternalStore } from 'react';

const held = new Set<number>();
const listeners = new Set<() => void>();
let listening = false;

function tell() { listeners.forEach((listener) => listener()); }

function listen() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  // Capture phase: a handler that stops the event further down does not hide it from here.
  window.addEventListener('pointerdown', (e) => { held.add(e.pointerId); tell(); }, true);
  const release = (e: PointerEvent) => { if (held.delete(e.pointerId)) tell(); };
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);
  // A release outside the window never arrives: no pointer counts as held once the page is left.
  window.addEventListener('blur', () => { if (held.size) { held.clear(); tell(); } });
}

function subscribe(listener: () => void) {
  listen();
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const pointerHeld = () => held.size > 0;
const neverHeld = () => false;

export function useAfterPointerRelease(wanted: boolean): boolean {
  const isHeld = useSyncExternalStore(subscribe, pointerHeld, neverHeld);
  const [shown, setShown] = useState(wanted);
  // Adjusting state while rendering: React renders again at once, before anything is painted.
  if (shown !== wanted && (!wanted || !isHeld)) setShown(wanted);
  return wanted && (shown || !isHeld);
}
