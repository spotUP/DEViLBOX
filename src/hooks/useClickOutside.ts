/**
 * useClickOutside - Shared hook for detecting clicks outside a referenced element.
 *
 * Uses `pointerdown` instead of `mousedown` so that touch and mouse input are
 * handled uniformly (Chrome 55+, including touch-only browsers like Tesla).
 *
 * What a press opened must not close at that same press: React runs this effect
 * before a `pointerdown` has reached the document, so an event older than the
 * listener is left alone (a menu opened on `pointerdown`, 2026-12-29).
 */

import { useEffect, useRef, type RefObject } from 'react';

interface UseClickOutsideOptions {
  /** Whether the hook is active. Pass `false` to disable (e.g. when a dropdown is closed). */
  enabled?: boolean;
  /** Selector string to skip closing when the click lands inside a matching ancestor.
   *  Defaults to `[data-context-menu]` for portal-rendered context-menu submenus. */
  portalSelector?: string;
}

export function useClickOutside(
  ref: RefObject<Element | null>,
  onClickOutside: () => void,
  options: UseClickOutsideOptions = {},
): void {
  const { enabled = true, portalSelector = '[data-context-menu]' } = options;

  // Keep callback ref stable so the listener always calls the latest version.
  const callbackRef = useRef(onClickOutside);
  callbackRef.current = onClickOutside;

  useEffect(() => {
    if (!enabled) return;

    const since = performance.now();
    const handler = (e: PointerEvent) => {
      if (e.timeStamp < since) return;
      const target = e.target as Node | null;
      if (!target) return;

      // Click is inside the ref element — ignore.
      if (ref.current?.contains(target)) return;

      // Click is inside a portal that should be considered "inside" (e.g. submenus).
      if (portalSelector && (target as Element).closest?.(portalSelector)) return;

      callbackRef.current();
    };

    document.addEventListener('pointerdown', handler);

    return () => {
      document.removeEventListener('pointerdown', handler);
    };
  }, [ref, enabled, portalSelector]);
}
