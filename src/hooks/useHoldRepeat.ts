/**
 * Hold-to-repeat for value buttons (+/-, up/down arrows, length steppers).
 *
 * Press steps once at once; holding repeats after a delay. The right mouse
 * button follows the tracker the editor imitates (research:
 * thoughts/shared/research/2026-12-12-value-button-hold-rmb.md):
 *  - pt2:    ProTracker 2.3 - no long delay, repeat every 4 vblanks (67 ms);
 *            right button = bigger step (+10 BPM/position/pattern, +16 volume).
 *  - ft2:    FastTracker II - 25 vblank delay (417 ms), repeat every 4 vblanks;
 *            right button repeats twice as fast with the same step.
 *  - modern: DOM default - 400 ms delay, 80 ms repeat, 25 ms after 1.2 s held;
 *            right button = bigger step (the caller picks its size).
 *
 * The step callback lives in a ref, so every repeat calls the latest one and
 * never reads stale values (docs/CONTROL_PATTERNS.md).
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import type React from 'react';
import { useFormatStore } from '@stores/useFormatStore';

export type HoldStyle = 'modern' | 'pt2' | 'ft2';
export type StepDir = 1 | -1;
/** big = right mouse button in a style where that means a bigger step. */
export type HoldStep = (dir: StepDir, big: boolean) => void;

export interface HoldTiming {
  delayMs: number;
  intervalMs: number;
  /** Right mouse button: 'big' passes big=true, 'fast' halves the interval. */
  rmb: 'big' | 'fast';
  accelerateAfterMs?: number;
  fastIntervalMs?: number;
}

const VBLANK_MS = 1000 / 60;

export const HOLD_TIMINGS: Record<HoldStyle, HoldTiming> = {
  // pt2_mouse.c:4238-4620 repeatCounter >= 4 (most arrows). PT2 has no first-repeat delay, but a
  // 67 ms one makes an ordinary mouse click (~80-150 ms down) step twice; one click must be one step,
  // so the first repeat waits PT2's own quarter-second buttonWaiting (pt2_mouse.c:2119-2128).
  pt2: { delayMs: 15 * VBLANK_MS, intervalMs: 4 * VBLANK_MS, rmb: 'big' },
  // ft2_pushbuttons.h:364 BUTTON_DOWN_DELAY 25, arrow delayFrames 4, ft2_pushbuttons.c:602 RMB >> 1.
  ft2: { delayMs: 25 * VBLANK_MS, intervalMs: 4 * VBLANK_MS, rmb: 'fast' },
  modern: { delayMs: 400, intervalMs: 80, rmb: 'big', accelerateAfterMs: 1200, fastIntervalMs: 25 },
};

/** Tracker style for the loaded song: MOD follows ProTracker, XM follows FastTracker II. */
export function holdStyleForFormat(format: string | null | undefined): HoldStyle {
  const f = (format ?? '').toUpperCase();
  if (f === 'MOD') return 'pt2';
  if (f === 'XM') return 'ft2';
  return 'modern';
}

/** Timer core, React-free so it can be tested with fake timers. */
export function createHoldRepeater(stepRef: { current: HoldStep }, timingRef: { current: HoldTiming }) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stop = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const start = (dir: StepDir, right: boolean) => {
    stop();
    const t = timingRef.current;
    const big = right && t.rmb === 'big';
    const interval = right && t.rmb === 'fast' ? t.intervalMs / 2 : t.intervalMs;
    stepRef.current(dir, big);
    let held = 0;
    const tick = (wait: number) => {
      timer = setTimeout(() => {
        held += wait;
        stepRef.current(dir, big);
        const fast = t.accelerateAfterMs !== undefined && held >= t.accelerateAfterMs;
        tick(fast ? t.fastIntervalMs ?? interval : interval);
      }, wait);
    };
    tick(t.delayMs);
  };
  return { start, stop };
}

export interface HoldButtonProps {
  onPointerDown: (e: React.PointerEvent) => void;
  onPointerUp: () => void;
  onPointerLeave: () => void;
  onPointerCancel: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onClick: (e: React.MouseEvent) => void;
}

/**
 * Returns a props factory: spread `hold(1)` on the increase button and
 * `hold(-1)` on the decrease button. Style defaults to the loaded song's tracker.
 */
export function useHoldRepeat(onStep: HoldStep, style?: HoldStyle): (dir: StepDir) => HoldButtonProps {
  const songFormat = useFormatStore((s) => s.songSourceFormat ?? s.songFormat);
  const resolvedStyle = style ?? holdStyleForFormat(songFormat);
  const stepRef = useRef(onStep);
  const timingRef = useRef<HoldTiming>(HOLD_TIMINGS[resolvedStyle]);
  useLayoutEffect(() => {
    stepRef.current = onStep;
    timingRef.current = HOLD_TIMINGS[resolvedStyle];
  });
  const repeaterRef = useRef<ReturnType<typeof createHoldRepeater> | null>(null);
  // Created on first use, so refs are only touched in handlers and effects.
  const repeater = () => (repeaterRef.current ??= createHoldRepeater(stepRef, timingRef));
  const stop = () => repeaterRef.current?.stop();

  useEffect(() => {
    // A button disabled at its limit mid-hold gets no pointerup of its own.
    const stopHeld = () => repeaterRef.current?.stop();
    window.addEventListener('blur', stopHeld);
    window.addEventListener('pointerup', stopHeld);
    return () => {
      window.removeEventListener('blur', stopHeld);
      window.removeEventListener('pointerup', stopHeld);
      stopHeld();
    };
  }, []);

  return (dir) => ({
    onPointerDown: (e) => {
      if (e.button !== 0 && e.button !== 2) return;
      if ((e.currentTarget as HTMLButtonElement).disabled) return;
      e.preventDefault();
      repeater().start(dir, e.button === 2);
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (e) => { e.preventDefault(); e.stopPropagation(); },
    // Keyboard activation (Enter/Space) arrives as a click with detail 0; pointer clicks are handled above.
    onClick: (e) => { if (e.detail === 0) stepRef.current(dir, false); },
  });
}
