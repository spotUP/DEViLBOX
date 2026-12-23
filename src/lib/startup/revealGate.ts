/**
 * The startup reveal gate: the app shows in one step, when its first view is drawn.
 *
 * index.html starts the React root hidden (`#root.boot-hidden`, visibility, so
 * everything mounts, lays out and draws while hidden) under the boot screen.
 * Each part that finishes late (the restored session, the pattern grid's first
 * worker frame, a lazy chunk on screen, the fonts) expects itself here and
 * reports when done. When nothing is pending the root is shown and the boot
 * screen fades out. A part that never reports cannot hold the app: at the
 * ceiling the app shows anyway and the console names the parts that missed it.
 *
 * Findings behind the parts: thoughts/shared/research/startup-reveal-2026-12-17.md
 */

import { useEffect } from 'react';

export const REVEAL_TIMEOUT_MS = 4000;

export interface RevealGate {
  /** A part that must finish before the app shows. Counted: expect twice, report twice. */
  expect(part: string): void;
  /** The part is done. Unknown or already reported parts are ignored. */
  report(part: string): void;
  readonly revealed: boolean;
}

export interface RevealGateOptions {
  timeoutMs: number;
  /** Called once: with no parts when all reported, with the missing parts at the ceiling. */
  onReveal: (missed: string[]) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
}

export function createRevealGate({ timeoutMs, onReveal, setTimer = (fn, ms) => setTimeout(fn, ms) }: RevealGateOptions): RevealGate {
  const pending = new Map<string, number>();
  let revealed = false;
  const reveal = (missed: string[]) => {
    if (revealed) return;
    revealed = true;
    pending.clear();
    onReveal(missed);
  };
  setTimer(() => reveal([...pending.keys()]), timeoutMs);
  return {
    expect(part) {
      if (!revealed) pending.set(part, (pending.get(part) ?? 0) + 1);
    },
    report(part) {
      const n = pending.get(part);
      if (revealed || n === undefined) return;
      if (n > 1) pending.set(part, n - 1); else pending.delete(part);
      if (pending.size === 0) reveal([]);
    },
    get revealed() { return revealed; },
  };
}

function showApp(missed: string[]): void {
  if (missed.length > 0 && !document.hidden) {
    console.warn(`[reveal] App shown at the ${REVEAL_TIMEOUT_MS} ms ceiling; still waiting on: ${missed.join(', ')}`);
  }
  // Two frames: the last report's own paint (a worker frame, a resolved chunk) lands first.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    document.getElementById('root')?.classList.remove('boot-hidden');
    appShown();
    const boot = document.getElementById('boot-screen');
    // A held boot screen (BootLook: audio still starting) stays up; BootLook fades it on release.
    if (boot && !boot.dataset.held) fadeOutBootScreen(boot);
  }));
}

let appShown: () => void = () => {};
const appShownPromise = new Promise<void>((resolve) => { appShown = resolve; });
/** Resolves when the app is no longer hidden behind the boot screen: the user can see it. */
export function whenAppShown(): Promise<void> { return appShownPromise; }

/** Fades the boot screen out and removes it. */
export function fadeOutBootScreen(boot: HTMLElement): void {
  boot.classList.add('boot-done');
  // Removed after the fade (no transition under prefers-reduced-motion, so a timer, not transitionend).
  setTimeout(() => boot.remove(), 400);
}

let gate: RevealGate | null = null;
function theGate(): RevealGate {
  gate ??= createRevealGate({ timeoutMs: REVEAL_TIMEOUT_MS, onReveal: showApp });
  return gate;
}

export function expectRevealPart(part: string): void { theGate().expect(part); }
export function reportRevealPart(part: string): void { theGate().report(part); }

/** Holds the reveal until the promise settles (either way). */
export function holdRevealUntil(part: string, promise: Promise<unknown>): void {
  expectRevealPart(part);
  void promise.catch(() => {}).finally(() => reportRevealPart(part));
}

/** Reports after the fonts in use have loaded and the current commit has painted. */
export function reportRevealPartWhenPainted(part: string): void {
  void document.fonts.ready.catch(() => {}).then(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => reportRevealPart(part)));
  });
}

/** Put inside a Suspense fallback: the reveal waits while the fallback shows. */
export function RevealHold({ part }: { part: string }): null {
  useEffect(() => {
    expectRevealPart(part);
    return () => reportRevealPart(part);
  }, [part]);
  return null;
}
