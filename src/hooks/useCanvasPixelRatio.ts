import { useSyncExternalStore } from 'react';
import { canvasPixelRatio } from '@/lib/canvasPixelRatio';

// The look's treatments live on <html data-format-treatments> (useThemeStore applyTheme); watching the
// attribute itself avoids depending on store-subscriber order.
const subscribe = (onChange: () => void): (() => void) => {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-format-treatments'] });
  window.addEventListener('resize', onChange); // devicePixelRatio changes (zoom, display move)
  return () => { observer.disconnect(); window.removeEventListener('resize', onChange); };
};

/** canvasPixelRatio() that re-renders on a look switch: put it in a canvas sizing effect's deps. */
export const useCanvasPixelRatio = (): number => useSyncExternalStore(subscribe, () => canvasPixelRatio(), () => 1);
