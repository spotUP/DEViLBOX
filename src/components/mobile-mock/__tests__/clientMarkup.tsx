import type React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { ResponsiveProvider } from '@/contexts/ResponsiveContext';

/**
 * Markup of an element after a client render. The app's Knob reads its face through a store without a server
 * snapshot, so `renderToStaticMarkup` cannot draw a screen that holds a knob.
 */
export const clientMarkup = (element: React.ReactElement): string => {
  const host = document.createElement('div');
  const root = createRoot(host);
  flushSync(() => root.render(<ResponsiveProvider>{element}</ResponsiveProvider>));
  const markup = host.innerHTML;
  root.unmount();
  return markup;
};
