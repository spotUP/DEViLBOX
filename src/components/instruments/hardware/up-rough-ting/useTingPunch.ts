/**
 * useTingPunch.ts - the punch effects of Up Rough Ting held from a view: which are on, and the pressure sent to the synth.
 * A punch is held (pointer or key down) or kept (right-click). Pressure is the real value of the pointer when it gives one,
 * else the time held: 64 at once, rising to 255 in 1.5 s, sent only when it changed, about 30 times a second. 0 lets go.
 */
import { useEffect, useRef, useState } from 'react';

export const TING_PUNCH_FIRST = 64, TING_PUNCH_FULL = 255, TING_PUNCH_RISE_MS = 1500, TING_PUNCH_EVERY_MS = 33;

interface Held { since: number; kept: boolean; real: number | null; sent: number }

/** The pressure of a pointer, 1 to 255, or null when the device gives none (a mouse and a plain touch report a fixed 0.5). */
export const tingPointerPressure = (e: { pointerType: string; pressure: number }): number | null =>
  e.pointerType !== 'mouse' && e.pressure > 0 && e.pressure !== 0.5 ? Math.max(1, Math.round(e.pressure * TING_PUNCH_FULL)) : null;

export interface TingPunch {
  /** the punches that are on */
  held: readonly number[];
  /** pointer or key down and up */
  hold: (punch: number, down: boolean) => void;
  /** right-click: keeps the punch on, the next one lets it go */
  keep: (punch: number) => void;
  /** a real pressure of the pointer that holds the punch, or null for none */
  press: (punch: number, pressure: number | null) => void;
}

export function useTingPunch(send: (punch: number, pressure: number) => void): TingPunch {
  const [held, setHeld] = useState<readonly number[]>([]);
  const sendRef = useRef(send);
  useEffect(() => { sendRef.current = send; });
  const on = useRef(new Map<number, Held>());
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const tick = (): void => {
    const now = performance.now();
    for (const [punch, h] of on.current) {
      const pressure = h.real ?? Math.min(TING_PUNCH_FULL, Math.round(TING_PUNCH_FIRST + (TING_PUNCH_FULL - TING_PUNCH_FIRST) * (now - h.since) / TING_PUNCH_RISE_MS));
      if (pressure !== h.sent) { h.sent = pressure; sendRef.current(punch, pressure); }
    }
  };
  const shown = (): void => {
    setHeld([...on.current.keys()]);
    if (on.current.size && timer.current === null) timer.current = setInterval(tick, TING_PUNCH_EVERY_MS);
    if (!on.current.size && timer.current !== null) { clearInterval(timer.current); timer.current = null; }
  };
  const start = (punch: number, kept: boolean): void => {
    on.current.set(punch, { since: performance.now(), kept, real: null, sent: 0 });
    tick();
    shown();
  };
  const letGo = (punch: number): void => {
    if (!on.current.delete(punch)) return;
    sendRef.current(punch, 0);
    shown();
  };
  const letGoRef = useRef(letGo);
  useEffect(() => { letGoRef.current = letGo; });

  useEffect(() => {
    // a key or pointer let go outside the window never tells us: what is held ends there, what was kept by right-click stays
    const blur = (): void => { for (const [punch, h] of [...on.current]) if (!h.kept) letGoRef.current(punch); };
    window.addEventListener('blur', blur);
    const all = on.current;
    return () => {
      window.removeEventListener('blur', blur);
      if (timer.current !== null) clearInterval(timer.current);
      timer.current = null;
      for (const punch of all.keys()) sendRef.current(punch, 0);
      all.clear();
    };
  }, []);

  return {
    held,
    hold: (punch, down) => {
      const h = on.current.get(punch);
      if (down) { if (!h) start(punch, false); } else if (h && !h.kept) letGo(punch);
    },
    keep: (punch) => {
      const h = on.current.get(punch);
      if (h?.kept) letGo(punch); else if (h) h.kept = true; else start(punch, true);
    },
    press: (punch, pressure) => {
      const h = on.current.get(punch);
      if (h) { h.real = pressure; tick(); }
    },
  };
}
