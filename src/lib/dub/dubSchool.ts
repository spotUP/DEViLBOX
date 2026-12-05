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
import { setMasterDeck } from '@/stores/useDJStore';
import type { MainView } from '@/stores/uiViews';

export interface DubSchoolLesson {
  id: string;
  personaId: Exclude<AutoDubPersonaId, 'custom'>;
  title: string;
  /** Phrase length the persona plays and the user answers. */
  bars: number;
  /** What to listen for while watching, in one line. */
  listenFor: string;
  /** The AutoDub gate this lesson teaches. */
  gate: DubSchoolGate;
  /** The moves that gate is taught with; the reference take uses only these. */
  moves: readonly string[];
}

export type DubSchoolGate = 'energy' | 'repetition' | 'consequence' | 'phraseArc' | 'surprise';

/** One lesson per persona (plan P4). Persona descriptions carry the style; this says what to watch. */
export const DUB_SCHOOL_LESSONS: readonly DubSchoolLesson[] = [
  { id: 'tubby-1', personaId: 'tubby', title: 'King Tubby: Lesson 1', bars: 4, listenFor: 'Which channel each move lands on, and on which beat.', gate: 'consequence', moves: ['delayPreset380', 'delayTimeThrow', 'springSlam', 'sonarPing'] },
  { id: 'scientist-1', personaId: 'scientist', title: 'Scientist: Lesson 1', bars: 4, listenFor: 'How often a move fires, and where the phrase is left dry.', gate: 'energy', moves: ['springSlam', 'snareCrack', 'subHarmonic', 'combSweep'] },
  { id: 'perry-1', personaId: 'perry', title: 'Lee "Scratch" Perry: Lesson 1', bars: 4, listenFor: 'Which moves surprise you, and what came just before them.', gate: 'surprise', moves: ['channelMute', 'tapeStop', 'reverseEcho', 'filterDrop', 'dubSiren', 'backwardReverb'] },
  { id: 'madProfessor-1', personaId: 'madProfessor', title: 'Mad Professor: Lesson 1', bars: 4, listenFor: 'How the moves build across the phrase toward its last bar.', gate: 'phraseArc', moves: ['combSweep', 'channelShape', 'snareCrack', 'delayPreset380', 'echoBuildUp'] },
  { id: 'jammy-1', personaId: 'jammy', title: 'Prince Jammy: Lesson 1', bars: 4, listenFor: 'Which moves repeat, and on which beat of the bar.', gate: 'repetition', moves: ['subHarmonic', 'springSlam', 'dubSiren', 'sonarPing'] },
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

/**
 * The tempo a take is timed and scored at: in the DJ view the set's master deck sets the tempo, elsewhere the
 * tracker transport. DJ view with no deck playing falls back to the transport.
 */
export function dubSchoolBpm(
  view: MainView,
  transportBpm: number,
  dj: Parameters<typeof setMasterDeck>[0],
): number {
  const m = view === 'dj' ? setMasterDeck(dj) : null;
  const deckBpm = m ? dj.decks[m].effectiveBPM : 0;
  return deckBpm > 0 ? deckBpm : transportBpm;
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

/**
 * Song time of the next bar line at or after `nowSec`.
 * shortcut: assumes song time 0 sits on a bar line (play starts at row 0), so a song that
 * starts mid-bar or changes tempo mid-phrase snaps off by a fraction of a bar.
 */
export function nextBarStartSec(nowSec: number, bpm: number): number {
  const bar = phraseSeconds(1, bpm);
  return Math.max(0, Math.ceil(nowSec / bar - 1e-9) * bar); // max: ceil(-1e-9) is -0
}

/**
 * Song time where the next pass of the looped phrase begins (the phrase loop started at
 * `loopStartSec`). Song time keeps running across loop wraps, so pass k starts at
 * loopStart + k * phrase; a Watch or Try started mid-loop waits for the next pass so it
 * answers the same passage.
 */
export function nextPhraseStartSec(nowSec: number, loopStartSec: number, bars: number, bpm: number): number {
  const phrase = phraseSeconds(bars, bpm);
  if (nowSec <= loopStartSec) return loopStartSec;
  return loopStartSec + Math.ceil((nowSec - loopStartSec) / phrase - 1e-9) * phrase;
}

/**
 * Most bars a Watch keeps the persona playing while it waits for a phrase pass with moves.
 * The persona's gates (intention, rule timing, fire roll, spacing) leave many single
 * passes empty once a lesson narrows it to a few moves, so one pass is not a demonstration.
 */
export const DUB_SCHOOL_WATCH_MAX_BARS = 16;

/** The moves of one phrase pass: entries with song time in [startSec, startSec + phrase). */
export function phrasePassTake(
  entries: readonly JournalEntry[],
  startSec: number,
  bars: number,
  bpm: number,
): DubSchoolTake {
  const endSec = startSec + phraseSeconds(bars, bpm);
  return { startSec, entries: entries.filter(e => e.timeSec >= startSec && e.timeSec < endSec) };
}

/**
 * Tracker rows in one phrase bar, for the replayer line loop.
 * shortcut: assumes 4 rows per beat (the tracker BPM convention dubSchoolBpm uses); a song
 * with another rows-per-beat loops a phrase of the wrong length.
 */
export const DUB_SCHOOL_ROWS_PER_BAR = 16;

/** How far ahead (beats) the deck cue lights a move, and how long after it stays lit. */
export const DUB_SCHOOL_CUE_LEAD_BEATS = 1;
export const DUB_SCHOOL_CUE_HOLD_BEATS = 0.5;

/**
 * The move the deck should light now: the earliest entry whose beat lies in
 * [now - hold, now + lead]. Watch passes the entries fired so far (lights the one just
 * played); Try passes the reference take (lights the one about to be due).
 */
export function schoolCueMoveId(
  take: DubSchoolTake,
  nowSec: number,
  bpm: number,
): string | null {
  const now = beatOf(nowSec, take.startSec, bpm);
  let best: JournalEntry | null = null;
  let bestBeat = Infinity;
  for (const e of take.entries) {
    const b = beatOf(e.timeSec, take.startSec, bpm);
    if (b >= now - DUB_SCHOOL_CUE_HOLD_BEATS && b <= now + DUB_SCHOOL_CUE_LEAD_BEATS && b < bestBeat) {
      best = e;
      bestBeat = b;
    }
  }
  return best ? best.moveId : null;
}
