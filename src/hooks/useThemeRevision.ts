import { useSyncExternalStore } from 'react';

// The attributes on <html> that carry the theme, the colour mode and the format look.
const THEME_ATTRIBUTES = ['class', 'data-theme', 'style', 'data-format-treatments'];

let revision = 0;
let observer: MutationObserver | null = null;
const listeners = new Set<() => void>();

const subscribe = (onChange: () => void): (() => void) => {
  listeners.add(onChange);
  if (!observer) {
    observer = new MutationObserver(() => { revision++; listeners.forEach((l) => l()); });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: THEME_ATTRIBUTES });
  }
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0) { observer?.disconnect(); observer = null; }
  };
};

/**
 * A number that changes when the theme's CSS variables change. Put it in the deps of a canvas
 * draw that reads colours with `resolveColor`, so the canvas repaints on a theme or mode switch.
 */
export const useThemeRevision = (): number => useSyncExternalStore(subscribe, () => revision, () => 0);
