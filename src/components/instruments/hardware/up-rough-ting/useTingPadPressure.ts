/**
 * useTingPadPressure.ts - how hard a pen or finger presses a drawn pad of Up Rough Ting, for that pad alone (a siren bends by it).
 * A mouse and a plain touch have no pressure: nothing is sent for them.
 */
import { useEffect, useRef } from 'react';
import { tingPointerPressure } from './useTingPunch';

/** Call the result when a pad goes down, inside its pointer event. `send` gets the pad and 1 to 255, and 0 when the pointer is up. */
export function useTingPadPressure(send: (pad: number, pressure: number) => void): (pad: number) => void {
  const sendRef = useRef(send);
  useEffect(() => { sendRef.current = send; });
  /** The pad that went down in this very event; the window hears the event after the pad. */
  const fresh = useRef<number | null>(null);
  useEffect(() => {
    const held = new Map<number, { pad: number; sent: number }>();
    const begin = (): void => { fresh.current = null; };
    const move = (e: PointerEvent): void => {
      const h = held.get(e.pointerId), pressure = tingPointerPressure(e);
      if (!h || pressure === null || pressure === h.sent) return;
      h.sent = pressure;
      sendRef.current(h.pad, pressure);
    };
    const down = (e: PointerEvent): void => {
      if (fresh.current !== null) held.set(e.pointerId, { pad: fresh.current, sent: 0 });
      fresh.current = null;
      move(e);
    };
    const drop = (id: number): void => {
      const h = held.get(id);
      held.delete(id);
      if (h?.sent) sendRef.current(h.pad, 0);
    };
    const up = (e: PointerEvent): void => drop(e.pointerId);
    const all = (): void => { for (const id of [...held.keys()]) drop(id); };
    window.addEventListener('pointerdown', begin, true);
    window.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('blur', all);
    return () => {
      window.removeEventListener('pointerdown', begin, true);
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('blur', all);
      all();
    };
  }, []);
  return (pad) => { fresh.current = pad; };
}
