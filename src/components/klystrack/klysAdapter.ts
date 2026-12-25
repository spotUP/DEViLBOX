/**
 * Klystrack adapter — Maps KlysNativeData to format-agnostic FormatChannel[].
 */

import type { ColumnDef, FormatCell, FormatChannel } from '@/components/shared/format-editor-types';
import type { KlysNativeData } from '@/types/tracker';
import { headerChars } from '@/lib/tracker/caretGeometry';

// Helper formatters
function noteToString(note: number): string {
  const NOTE_NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
  if (note === 0xFF || note === 0) return '---';
  if (note === 0xFE || note === 97) return '===';
  if (note < 0 || note > 95) return '???';
  return `${NOTE_NAMES[note % 12]}${Math.floor(note / 12)}`;
}

function ctrlToString(ctrl: number): string {
  if (ctrl === 0) return '.';
  if (ctrl & 1) return 'L';
  if (ctrl & 2) return 'S';
  if (ctrl & 4) return 'V';
  return ctrl.toString(16).toUpperCase();
}

function hex2(val: number): string {
  return val.toString(16).toUpperCase().padStart(2, '0');
}

function hex4(val: number): string {
  return val.toString(16).toUpperCase().padStart(4, '0');
}

// Column definitions for klystrack: Note | Inst | Ctrl | Vol | Cmd
export const KLYS_COLUMNS: ColumnDef[] = [
  {
    key: 'note',
    label: 'Note',
    charWidth: 3,
    type: 'note',
    color: 'var(--color-text-secondary)',
    emptyColor: 'var(--color-border-light)',
    emptyValue: 0xFF,
    formatter: noteToString,
  },
  {
    key: 'instrument',
    label: 'Instrument', headerChars: headerChars('Instrument'),
    charWidth: 2,
    type: 'hex',
    color: '#60e060',
    emptyColor: 'var(--color-border-light)',
    emptyValue: 0xFF,
    hexDigits: 2,
    formatter: hex2,
  },
  {
    key: 'ctrl',
    label: 'Ct',
    charWidth: 1,
    type: 'hex',
    color: '#ff66cc',
    emptyColor: 'var(--color-border-light)',
    emptyValue: 0,
    hexDigits: 1,
    formatter: ctrlToString,
  },
  {
    key: 'volume',
    label: 'Volume', headerChars: headerChars('Volume'),
    charWidth: 2,
    type: 'hex',
    color: '#55aaff',
    emptyColor: 'var(--color-border-light)',
    emptyValue: 0xFF,
    hexDigits: 2,
    formatter: hex2,
  },
  {
    key: 'command',
    label: 'Command', headerChars: headerChars('Command'),
    charWidth: 4,
    type: 'hex',
    color: '#ffaa55',
    emptyColor: 'var(--color-border-light)',
    emptyValue: 0,
    hexDigits: 4,
    formatter: hex4,
  },
];

export const FX_LOOP_PATTERN = 0x0D00;
export const FX_SKIP_PATTERN = 0x2D00;

/** The pattern step a channel plays on one song row. */
export interface KlysPlayedCell { patternIdx: number; stepIdx: number; noteOffset: number }

/** One pass of the player: per song row it plays, every channel's step (null: the channel plays nothing). */
export interface KlysPlayedRows {
  rows: ReadonlyMap<number, readonly (KlysPlayedCell | null)[]>;
  /** Song rows a Skip Pattern command lands on, inside the song. */
  landings: readonly number[];
}

/**
 * The player's row walk (mus_advance_tick, music.c) from song row `from` to the end of the song.
 *
 * On a row's first tick a channel takes its entries up to that row. After its last tick, channel by channel:
 * Loop Pattern (0D) sets the channel's step; Skip Pattern (2D) moves the SONG on by the steps left in this channel's
 * pattern and ends the pattern on this channel only. Two skips on one row add up, and the other channels go on with
 * their own next step, behind the song row, until their next entry.
 */
export function walkKlysRows(nativeData: KlysNativeData, from = 0): KlysPlayedRows {
  const { patterns, songLength } = nativeData;
  const tracks = Array.from({ length: nativeData.channels }, (_, ch) => ({
    entries: nativeData.sequences[ch]?.entries ?? [], next: 0, at: null as KlysPlayedCell | null,
  }));
  const rows = new Map<number, (KlysPlayedCell | null)[]>();
  const landings: number[] = [];
  for (let row = from; row < songLength;) {
    for (const t of tracks) {
      for (; t.next < t.entries.length && t.entries[t.next].position <= row; t.next++) {
        const e = t.entries[t.next];
        const stepIdx = row - e.position;
        t.at = stepIdx < (patterns[e.pattern]?.numSteps ?? 0) ? { patternIdx: e.pattern, stepIdx, noteOffset: e.noteOffset } : null;
      }
    }
    rows.set(row, tracks.map((t) => t.at));
    let to = row + 1;
    for (const t of tracks) {
      if (!t.at) continue;
      const { numSteps, steps } = patterns[t.at.patternIdx];
      const command = steps[t.at.stepIdx]?.command ?? 0;
      if ((command & 0xFF00) === FX_SKIP_PATTERN) {
        to += numSteps - t.at.stepIdx - 1;
        t.at = null;
        continue;
      }
      const stepIdx = (command & 0xFF00) === FX_LOOP_PATTERN ? command & 0xFF : t.at.stepIdx + 1;
      t.at = stepIdx < numSteps ? { ...t.at, stepIdx } : null;
    }
    if (to > row + 1 && to < songLength) landings.push(to);
    row = to;
  }
  return { rows, landings };
}

/** The first pass, kept per song object: the store replaces the object on every edit. */
const walks = new WeakMap<KlysNativeData, KlysPlayedRows>();
export function klysPlayedRows(nativeData: KlysNativeData): KlysPlayedRows {
  let walk = walks.get(nativeData);
  if (!walk) walks.set(nativeData, walk = walkKlysRows(nativeData));
  return walk;
}

/** What the grid leaves out because of Skip Pattern commands, or null when it shows everything the song plays. */
export function klysSkipNotice(nativeData: KlysNativeData): string | null {
  const { rows } = klysPlayedRows(nativeData);
  const skipped = nativeData.songLength - rows.size;
  if (skipped <= 0) return null;
  // The player starts the repeat with every channel at the song row, also those that ran behind it in the first pass.
  const repeat = walkKlysRows(nativeData, nativeData.loopPoint).rows;
  const first = [...rows].filter(([row]) => row >= nativeData.loopPoint);
  const same = JSON.stringify(first) === JSON.stringify([...repeat]);
  return `${skipped} rows never play and are not shown${same ? '' : ', the repeat plays other rows than the first pass'}`;
}

/** The song rows the pattern view shows: one sequence step, from its first song row up to the next step. */
export interface KlysWindow {
  /** First song row of the step. */
  start: number;
  /** Song rows in the step (at least 1). */
  length: number;
}

/**
 * The window of song rows holding `songRow`: the sequence step (klysSequenceSteps) it falls in, up to the next
 * step or the end of the song. The pattern view draws these song rows; the matrix highlights the same step.
 */
export function klysWindowAt(nativeData: KlysNativeData, steps: readonly number[], songRow: number): KlysWindow {
  const i = klysStepIndexAt(steps, songRow);
  const start = steps[i] ?? 0;
  let end = steps[i + 1] ?? Math.max(nativeData.songLength, start + 1);
  // Rows a Skip Pattern command jumps over: always the tail of a step, the row it lands on starts one.
  const { rows } = klysPlayedRows(nativeData);
  if (rows.has(start)) while (end > start + 1 && !rows.has(end - 1)) end--;
  return { start, length: Math.max(1, end - start) };
}

/**
 * Which pattern step channel `ch` plays at song row `songRow`, as the player's walk has it. Null where the channel is
 * silent and on a row that never plays.
 */
export function klysCellAt(nativeData: KlysNativeData, ch: number, songRow: number): KlysPlayedCell | null {
  return klysPlayedRows(nativeData).rows.get(songRow)?.[ch] ?? null;
}

const EMPTY_CELL: FormatCell = { note: 0xFF, instrument: 0xFF, ctrl: 0, volume: 0xFF, command: 0 };

/**
 * The pattern view's channels for a window of song rows. Row r of every channel is song row window.start + r,
 * and each channel shows the step IT plays there (klysCellAt): klystrack channels start their patterns at their
 * own song rows, so a channel whose entry starts mid-step is drawn at its own offset, in line with what plays
 * (KLYS-CHANNEL-ROW-OFFSET: every channel used to be drawn from row 0 of its pattern, at channel 0's row).
 */
export function klysToFormatChannels(nativeData: KlysNativeData, window: KlysWindow): FormatChannel[] {
  const result: FormatChannel[] = [];
  for (let ch = 0; ch < nativeData.channels; ch++) {
    const rows: FormatCell[] = [];
    const trackSteps: (number | null)[] = [];
    for (let r = 0; r < window.length; r++) {
      const at = klysCellAt(nativeData, ch, window.start + r);
      trackSteps.push(at ? at.stepIdx : null);
      const step = at ? nativeData.patterns[at.patternIdx].steps[at.stepIdx] : undefined;
      rows.push(step
        ? { note: step.note, instrument: step.instrument, ctrl: step.ctrl, volume: step.volume, command: step.command }
        : EMPTY_CELL);
    }
    const head = klysCellAt(nativeData, ch, window.start);
    const transpose = head && head.noteOffset !== 0 ? ` ${head.noteOffset > 0 ? '+' : ''}${head.noteOffset}` : '';
    result.push({
      label: head ? `${ch + 1}: Pattern ${head.patternIdx}${transpose}` : `Channel ${ch + 1}`,
      patternLength: window.length,
      rows,
      // Insert / delete step (originalFormatKeys): row r is step trackSteps[r] of pattern trackIndex.
      trackIndex: head?.patternIdx,
      trackSteps,
      // The gutter numbers song rows like klystrack's pattern view (pattern.c), not rows of the window.
      firstRowNumber: window.start,
      isPatternChannel: true,
    });
  }
  return result;
}

/**
 * The rows of the klystrack sequence matrix: every song row at which some
 * channel's sequence starts a pattern, ascending (the union over channels).
 *
 * A klystrack sequence entry sits at a song ROW (KlysNativeSeqEntry.position),
 * not at an order index, and songLength counts rows. A matrix with one row per
 * song row is almost all empty slots - entries every 32/64 rows - and rides the
 * play head one step per ROW; one row per sequence step shows every entry and
 * steps once per pattern.
 *
 * In a song with Skip Pattern commands the row a skip lands on starts a step too, and a step none of whose rows play
 * is left out: every step is then one unbroken run of song rows.
 */
export function klysSequenceSteps(nativeData: KlysNativeData): number[] {
  const set = new Set<number>();
  for (let ch = 0; ch < nativeData.channels; ch++) {
    for (const e of nativeData.sequences[ch]?.entries ?? []) set.add(e.position);
  }
  if (set.size === 0) set.add(0);
  const { rows, landings } = klysPlayedRows(nativeData);
  for (const row of landings) set.add(row);
  const steps = [...set].sort((a, b) => a - b);
  return landings.length === 0 ? steps : steps.filter((row) => rows.has(row) || row >= nativeData.songLength);
}

/** The matrix row (index into `steps`) that holds song row `songRow`: the last step at or before it. */
export function klysStepIndexAt(steps: readonly number[], songRow: number): number {
  let lo = 0;
  let hi = steps.length - 1;
  if (hi < 0 || songRow < steps[0]) return 0;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (steps[mid] <= songRow) lo = mid; else hi = mid - 1;
  }
  return lo;
}
