/**
 * Format tutorials: chaptered, action-gated steps that run on the tour engine.
 *
 * A step is a tour step (`id` + `narration`, so the Kokoro narration renderer can read it
 * the same way it reads TOUR_SCRIPT) plus what an in-depth tutorial needs: a title, tips,
 * the panel it belongs to, a `done` check on app state, and a Show Me action.
 *
 * This file is pure: no stores, no audio. A format's content lives in
 * `tutorials/<format>Tutorial.ts` (text + pure checks on a snapshot type) and its store
 * access in `tutorials/<format>TutorialRuntime.ts`. `bindTutorial` joins the two and hides
 * the snapshot type, so the engine, the store and the side panel are format independent.
 */
import type { TourStep } from './tourScript';

export interface TutorialStep<S, K extends string = string> extends Pick<TourStep, 'id' | 'narration'> {
  title: string;
  /**
   * CSS selectors of the control the step asks the user to click or type into, in priority
   * order: the first one on screen is highlighted. Absent = nothing to point at.
   */
  spotlight?: readonly string[];
  /** Production tips and format quirks, shown under the narration. Not narrated. */
  tips?: string[];
  /** One line: what the user must do for the step to count as done. */
  goal?: string;
  /** Panel whose "?" button can open this step. */
  panel?: string;
  /** With `panel`: true when this step is the one for what the panel shows now. */
  onScreen?: (s: S) => boolean;
  /** Action gate. Absent = text-only step, Next is always enabled. */
  done?: (s: S) => boolean;
  /** Key of the runtime action that performs the step for the user. */
  showMe?: K;
}

export interface TutorialChapter<S, K extends string = string> {
  id: string;
  title: string;
  steps: TutorialStep<S, K>[];
}

export interface Tutorial<S, K extends string = string> {
  id: string;
  title: string;
  chapters: TutorialChapter<S, K>[];
}

export interface FlatTutorialStep<S, K extends string = string> {
  chapter: number;
  step: TutorialStep<S, K>;
}

export function flattenTutorial<S, K extends string>(t: Tutorial<S, K>): FlatTutorialStep<S, K>[] {
  return t.chapters.flatMap((c, chapter) => c.steps.map((step) => ({ chapter, step })));
}

/** null = the step has no gate. */
export function stepDone<S>(step: TutorialStep<S>, s: S): boolean | null {
  return step.done ? step.done(s) : null;
}

/**
 * Step a panel's "?" button opens: the first step of that panel whose `onScreen` matches
 * the current state, else the first step of that panel. -1 when the panel has no step.
 */
export function resolveHelpStep<S, K extends string>(t: Tutorial<S, K>, panel: string, s: S): number {
  const flat = flattenTutorial(t);
  const match = flat.findIndex((f) => f.step.panel === panel && f.step.onScreen?.(s) === true);
  return match >= 0 ? match : flat.findIndex((f) => f.step.panel === panel);
}

/** What the side panel shows for one step. */
export interface TutorialStepText {
  id: string;
  chapter: number;
  title: string;
  narration: string;
  tips: string[];
  goal: string | null;
  hasShowMe: boolean;
  spotlight: readonly string[];
}

/** What the store holds: text only, no functions. */
export interface TutorialText {
  id: string;
  title: string;
  chapters: { id: string; title: string; firstStep: number }[];
  steps: TutorialStepText[];
}

/** A tutorial bound to live app state. The snapshot type is hidden behind closures. */
export interface TutorialRuntime {
  text: TutorialText;
  /** null = step has no gate. */
  isDone(index: number): boolean | null;
  /** Flat step index for a panel's "?" button, -1 if the panel has no step. */
  helpStep(panel: string): number;
  /** Call `onChange` when state that a gate reads has changed. Returns unsubscribe. */
  subscribe(onChange: () => void): () => void;
  showMe(index: number): Promise<void>;
}

export interface TutorialIO<S, K extends string> {
  snapshot: () => S;
  subscribe: (onChange: () => void) => () => void;
  /** One action per Show Me key: a missing action is a compile error. */
  showMe: Record<K, () => void | Promise<void>>;
}

export function bindTutorial<S, K extends string>(t: Tutorial<S, K>, io: TutorialIO<S, K>): TutorialRuntime {
  const flat = flattenTutorial(t);
  let first = 0;
  const chapters = t.chapters.map((c) => {
    const entry = { id: c.id, title: c.title, firstStep: first };
    first += c.steps.length;
    return entry;
  });
  return {
    text: {
      id: t.id,
      title: t.title,
      chapters,
      steps: flat.map(({ chapter, step }) => ({
        id: step.id,
        chapter,
        title: step.title,
        narration: step.narration,
        tips: step.tips ?? [],
        goal: step.goal ?? null,
        hasShowMe: step.showMe !== undefined,
        spotlight: step.spotlight ?? [],
      })),
    },
    isDone: (index) => (flat[index] ? stepDone(flat[index].step, io.snapshot()) : null),
    helpStep: (panel) => resolveHelpStep(t, panel, io.snapshot()),
    subscribe: io.subscribe,
    showMe: async (index) => {
      const key = flat[index]?.step.showMe;
      if (key !== undefined) await io.showMe[key]();
    },
  };
}

/**
 * What entering or re-checking a step does. Pure, so the gate rules have one home.
 * - `advance`: the gate turned true while the user was on the step.
 * - `blocked`: Next is disabled.
 * Context help (opened from a "?" button) never blocks and never advances on its own.
 */
export function gateState(done: boolean | null, wasDone: boolean | null, context: boolean): { advance: boolean; blocked: boolean } {
  if (context || done === null) return { advance: false, blocked: false };
  return { advance: done && wasDone === false, blocked: !done };
}
