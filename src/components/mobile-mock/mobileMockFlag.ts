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

/** Theme ids of the Silver 303 looks start with this: `silver-mock-<light>`, the colour night adds `-<lamp colour>`. */
export const SILVER_THEME_ID = 'silver-mock-';
export const SILVER_LIGHT_LABELS: Record<SilverLight, string> = { day: 'Day', night: 'Night', colour: 'Night with instrument colour' };

/** The panel light of a Silver 303 theme id, null for every other theme. */
export function silverLightOf(themeId: string): SilverLight | null {
  if (!themeId.startsWith(SILVER_THEME_ID)) return null;
  const rest = themeId.slice(SILVER_THEME_ID.length);
  return SILVER_LIGHTS.find((light) => rest === light || rest.startsWith(`${light}-`)) ?? null;
}

/** Show a Silver 303 look as the app theme. The look module is heavy, so it loads on first use. */
export const showSilverLight = (light: SilverLight): Promise<void> =>
  import('./silverAppLook').then(({ showSilverLook }) => showSilverLook(light));
