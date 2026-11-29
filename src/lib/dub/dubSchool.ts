/**
 * T24 dub school, pure part: the lesson table, the watch / try / compare
 * steps, and the scoring of a user's take against a persona's take.
 *
 * No new scorer: both takes are slices of the one performance journal, and
 * `compareJournalToReplay` pairs them move by move. Journal rows are
 * PATTERN-relative, so a phrase replayed later sits on different rows; both
 * takes are therefore re-expressed as beats since the take started (from the
 * monotonic `timeSec`) before they are compared.
 */

import type { AutoDubPersonaId } from '@/stores/useDubStore';
import type { JournalEntry, PerformanceJournal } from './performanceJournal';
import { JOURNAL_VERSION } from './performanceJournal';
import { compareJournalToReplay, type JournalReplayReport, type ReplayFire } from './journalReplay';
import type { MoveOrigin } from './performanceContext';

export interface DubSchoolLesson {
  id: string;
  personaId: Exclude<AutoDubPersonaId, 'custom'>;
  title: string;
  /** Phrase length the persona plays and the user answers. */
  bars: number;
  /** What to listen for while watching, in one line. */
  listenFor: string;
}

/** One lesson per persona (plan P4). Persona descriptions carry the style; this says what to watch. */
export const DUB_SCHOOL_LESSONS: readonly DubSchoolLesson[] = [
  { id: 'tubby-1', personaId: 'tubby', title: 'King Tubby: Lesson 1', bars: 4, listenFor: 'Which channel each move lands on, and on which beat.' },
  { id: 'scientist-1', personaId: 'scientist', title: 'Scientist: Lesson 1', bars: 4, listenFor: 'How often a move fires, and where the phrase is left dry.' },
  { id: 'perry-1', personaId: 'perry', title: 'Lee "Scratch" Perry: Lesson 1', bars: 4, listenFor: 'Which moves surprise you, and what came just before them.' },
  { id: 'madProfessor-1', personaId: 'madProfessor', title: 'Mad Professor: Lesson 1', bars: 4, listenFor: 'How the moves build across the phrase toward its last bar.' },
  { id: 'jammy-1', personaId: 'jammy', title: 'Prince Jammy: Lesson 1', bars: 4, listenFor: 'Which moves repeat, and on which beat of the bar.' },
];

export type DubSchoolStep = 'idle' | 'watch' | 'try' | 'compare';

export type DubSchoolAction = 'start' | 'watchDone' | 'tryDone' | 'retry' | 'reset';

/** The lesson loop. Unknown transitions keep the current step. */
export function nextDubSchoolStep(step: DubSchoolStep, action: DubSchoolAction): DubSchoolStep {
  if (action === 'reset') return 'idle';
  switch (step) {
    case 'idle': return action === 'start' ? 'watch' : step;
    case 'watch': return action === 'watchDone' ? 'try' : step;
    case 'try': return action === 'tryDone' ? 'compare' : step;
    case 'compare':
      if (action === 'retry') return 'try';
      if (action === 'start') return 'watch';
      return step;
  }
}

/** Phrase length in seconds at a tempo (4 beats per bar). */
export function phraseSeconds(bars: number, bpm: number): number {
  return (bars * 4 * 60) / Math.max(1, bpm);
}

/** The entries of one origin that were not in the journal when the take started. */
export function takeSince(
  journal: PerformanceJournal,
  before: ReadonlySet<string>,
  origin: MoveOrigin,
): JournalEntry[] {
  return journal.entries.filter(e => e.origin === origin && !before.has(e.invocationId));
}

/** Beats since the take started. Takes start on the button press, not on the bar. */
function beatOf(timeSec: number, startSec: number, bpm: number): number {
  return ((timeSec - startSec) * bpm) / 60;
}

/** Default tolerance: half a beat either side still counts as on time. */
export const DUB_SCHOOL_BEAT_TOLERANCE = 0.5;

export interface DubSchoolTake {
  entries: readonly JournalEntry[];
  /** Song time (`timeSec`) at the moment the take began. */
  startSec: number;
}

/**
 * Score the user's take against the persona's.
 * matched = right move, channel and beat; misplaced = early or late;
 * missing = the persona did it, the user did not; unexplained = extra.
 */
export function scoreDubSchoolTake(
  reference: DubSchoolTake,
  user: DubSchoolTake,
  bpm: number,
  beatTolerance = DUB_SCHOOL_BEAT_TOLERANCE,
): JournalReplayReport {
  const refJournal: PerformanceJournal = {
    version: JOURNAL_VERSION,
    entries: reference.entries.map(e => ({ ...e, row: beatOf(e.timeSec, reference.startSec, bpm) })),
  };
  const fires: ReplayFire[] = user.entries.map(e => ({
    moveId: e.moveId,
    channelId: e.channelId,
    row: beatOf(e.timeSec, user.startSec, bpm),
  }));
  return compareJournalToReplay(refJournal, fires, { rowTolerance: beatTolerance });
}

/** "bar.beat" (1-based) for a beat offset into the phrase. */
export function barBeatLabel(beat: number): string {
  const b = Math.max(0, beat);
  return `${Math.floor(b / 4) + 1}.${Math.floor(b % 4) + 1}`;
}

/** Beat offset of an entry inside its take. */
export function entryBeat(entry: JournalEntry, take: DubSchoolTake, bpm: number): number {
  return beatOf(entry.timeSec, take.startSec, bpm);
}
