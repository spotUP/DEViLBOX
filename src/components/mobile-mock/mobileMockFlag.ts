/**
 * ?mobile-mock: phone and tablet layout mockups (src/components/mobile-mock). Read once per page
 * load like ?drafts. main.tsx calls this only under import.meta.env.DEV, so a production bundle
 * never holds the page. `?mobile-mock` is the index; `?mobile-mock=<screen id>` is one screen full size.
 */
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

export function isMobileMockPage(search: string): boolean {
  return new URLSearchParams(search).has('mobile-mock');
}

/** The lazily loaded mockup page when the flag is in `search`, else null. */
export function mobileMockPageFor(search: string): LazyExoticComponent<ComponentType> | null {
  return isMobileMockPage(search) ? lazy(() => import('./MobileMockPage')) : null;
}

export const SILVER_LIGHTS = ['day', 'night', 'colour'] as const;
export type SilverLight = typeof SILVER_LIGHTS[number];

/**
 * ?silver-look: the Silver themes drawn over the real app (silverAppLook), so the MCP bridge stays on.
 * `?silver-look` is day; `?silver-look=night` and `?silver-look=colour` start in those lights. Null without the flag.
 */
export function silverLookFor(search: string): SilverLight | null {
  const value = new URLSearchParams(search).get('silver-look');
  if (value === null) return null;
  return SILVER_LIGHTS.find((light) => light === value) ?? 'day';
}
