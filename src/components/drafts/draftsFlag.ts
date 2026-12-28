/**
 * ?drafts: the visual drafts page (src/components/drafts). Read once per page load like ?quiet.
 * main.tsx calls this only under import.meta.env.DEV, so a production bundle never holds the page.
 */
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

export function isDraftsPage(search: string): boolean {
  return new URLSearchParams(search).has('drafts');
}

/** The lazily loaded drafts page when the flag is in `search`, else null. */
export function draftsPageFor(search: string): LazyExoticComponent<ComponentType> | null {
  return isDraftsPage(search) ? lazy(() => import('./DraftsPage')) : null;
}

/** ?draft-look=<id>: a draft look laid over the real app (not a page of its own). Null without the flag. */
export function draftLook(search: string): string | null {
  return new URLSearchParams(search).get('draft-look');
}
