/**
 * Tutorial registry. A new format adds `<format>Tutorial.ts` (text + pure checks),
 * `<format>TutorialRuntime.ts` (store access) and one loader line here.
 */
import type { TutorialRuntime } from '../tutorial';

const LOADERS = {
  'gt-ultra': () => import('./gtUltraTutorialRuntime').then((m) => m.GT_ULTRA_TUTORIAL_RUNTIME),
} satisfies Record<string, () => Promise<TutorialRuntime>>;

export type TutorialId = keyof typeof LOADERS;

export function loadTutorial(id: TutorialId): Promise<TutorialRuntime> {
  return LOADERS[id]();
}

/** Open the tutorial side panel: the full run, or with `panel` the context help of that panel. */
export function openTutorial(id: TutorialId, panel?: string): void {
  void import('../TourEngine').then(({ getTourEngine }) => getTourEngine().startTutorial(id, panel));
}
