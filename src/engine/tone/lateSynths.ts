/**
 * How long a song waits for its synths, and what happens to the ones that are not ready by then.
 *
 * A synth that never answers must not hold back the others: after SYNTH_START_LIMIT_MS the song goes on without it and
 * the person is told its name. It is not given up: its load goes on, the song leaves its notes out until it answers
 * (kept, they would all sound at once), and from then on it plays.
 */
import { notify } from '@stores/useNotificationStore';
import { SynthRegistry } from '../registry/SynthRegistry';

/**
 * Ten seconds, for all synths of a song together. A cold page took 3.2 to 3.6 s from the first Play to its sound on the
 * owner's Mac (row PLAY-BEFORE-RESTORE-LOST), so this is about three times a slow normal start. On a slow phone line
 * (1.6 Mbit/s) it carries 2 MB: the TB-303 is 0.2 MB, and all but the largest engines fit. The engines with a limit of
 * their own (MAME chips, V2, Furnace) had also settled on ten.
 */
export const SYNTH_START_LIMIT_MS = 10_000;

/** An offline render has no listener to keep waiting: a synth that is left out would be missing from the file. */
const OFFLINE_START_LIMIT_MS = 180_000;
let startLimitMs = SYNTH_START_LIMIT_MS;
export const synthStartLimitMs = (): number => startLimitMs;
export function renderOffline(): void { startLimitMs = OFFLINE_START_LIMIT_MS; }

export interface SynthStart {
  /** The instrument, as the person knows it. */
  name: string;
  /** What is waited for: the synth, or the token of a synth type whose code is still loading. */
  synth: object;
  ready: () => unknown;
  /** True when the song it was for has gone: a failure after that is nobody's concern. */
  gone?: () => boolean;
}

const starting = new WeakSet<object>();
const late = new WeakSet<object>();
const failed = new WeakSet<object>();
const typeTokens = new Map<string, object>();

/** It has been asked to start and has not answered yet. */
export const isStartingSynth = (synth: object): boolean => starting.has(synth);

/** The song started without this synth, and it has not answered since: leave its notes out. */
export const isLateSynth = (synth: object): boolean => late.has(synth);

/** Its load failed. It does not try again by itself: build a new one. */
export const hasFailedToStart = (synth: object): boolean => failed.has(synth);

/** Stands for a synth type in a SynthStart. A failed load gets a new one, so the next try counts again. */
export function synthTypeToken(type: string): object {
  let token = typeTokens.get(type);
  if (!token || failed.has(token)) typeTokens.set(type, token = {});
  return token;
}

/** The code of this synth type is not here (yet): there is nothing to build, and a stand-in would play a wrong sound. */
export function isSynthTypeMissing(type: string | undefined): boolean {
  const token = type === undefined ? undefined : typeTokens.get(type);
  return !!token && (late.has(token) || failed.has(token)) && !SynthRegistry.has(type!);
}

const listed = (names: string[]): string => [...new Set(names)].join(', ');

function tellFailed(failures: Array<{ name: string; reason: unknown }>): void {
  console.error('[ToneEngine] Some synths failed to initialize:', failures);
  notify.error(`Could not start ${listed(failures.map((f) => f.name))}: no sound from it. Press Play to try again.`);
}

function tellLate(names: string[]): void {
  console.warn('[ToneEngine] Synths not ready in time, the song goes on without them:', names);
  const several = new Set(names).size > 1;
  notify.warning(`${listed(names)} ${several ? 'are' : 'is'} still loading. The song plays without ${several ? 'them until they are' : 'it until it is'} ready.`);
}

/**
 * Wait for these synths until `deadline` (Date.now()), at most. Failed and late ones are named to the person.
 * `audioRuns`: false while the page has no audio yet (before the first click). Some synths cannot start before that,
 * so the time then only ends the wait; the next Play gives them their full time.
 */
export async function awaitSynthStarts(starts: SynthStart[], deadline: number, audioRuns: () => boolean): Promise<void> {
  const waiting = new Set<SynthStart>();
  const failures: Array<{ name: string; reason: unknown }> = [];
  let over = false;
  const settled = Promise.all(starts.map(async (start) => {
    if (late.has(start.synth)) return; // told already; the wait that found it late still watches it
    waiting.add(start);
    starting.add(start.synth);
    try {
      await start.ready();
    } catch (reason) {
      if (failed.has(start.synth)) return; // another wait has told it
      failed.add(start.synth);
      if (over && start.gone?.()) return;
      if (over) tellFailed([{ name: start.name, reason }]);
      else failures.push({ name: start.name, reason });
    } finally {
      waiting.delete(start);
      starting.delete(start.synth);
      late.delete(start.synth);
    }
  }));

  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    settled,
    new Promise<void>((resolve) => { timer = setTimeout(resolve, Math.max(0, deadline - Date.now())); }),
  ]);
  clearTimeout(timer);
  over = true;

  if (failures.length > 0) tellFailed(failures);
  if (waiting.size === 0 || !audioRuns()) return;
  for (const start of waiting) late.add(start.synth);
  tellLate([...waiting].map((start) => start.name));
}

/** A synth built while the song already plays: its notes stay out until it answers. */
export function joinWhenReady(start: SynthStart): void {
  void awaitSynthStarts([start], 0, () => true);
}
