/**
 * usePanelSteps.ts - the step keys of a drawn hardware panel ARE the pattern (owner 2026-12-26: "Steps are the pattern",
 * "One channel per voice"). There is no second sequencer and no copy of the data: a lit step is a note in the current
 * pattern, and a press writes or clears that note through the tracker store, so undo, format limits and playback are the
 * grid's own. One step = one row; a pattern longer than sixteen rows has pages.
 */
import { useEffect, useMemo, useState, type RefObject } from 'react';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useCursorStore } from '@stores/useCursorStore';
import { useTransportStore } from '@stores/useTransportStore';
import { notify } from '@stores/useNotificationStore';
import { activeSongCapabilities } from '@hooks/useSongCapabilities';
import { hasVolumeColumn } from '@/lib/formats/songCapabilities';
import { channelCountIsFixed, getActiveFormatLimits } from '@/lib/formatCompatibility';
import { MAX_CHANNELS } from '@/constants/trackerConstants';
import { isPitchedNote } from '@/lib/tracker/noteValue';
import { playheadStateNow } from '@engine/playheadRow';
import { cellHasTd3Flag, td3FlagToggle, TD3_FLAG_ACCENT } from '@engine/td3Step';
import type { Pattern, TrackerCell } from '@typedefs/tracker';

export const STEPS = 16;
/** What a cleared step leaves: the note and what belongs to it. Effect commands of the row stay. */
const NO_NOTE = { note: 0, instrument: 0, volume: 0, flag1: 0, flag2: 0, flag3: 0, flag4: 0 } satisfies Partial<TrackerCell>;
/** Volume column of a soft hit: 0x10 + 32 of 64, the half velocity of the panel's Soft keys. */
const SOFT = 0x30;
const isSoft = (volume: number | undefined): boolean => volume !== undefined && volume >= 0x10 && volume < 0x40;

export interface StepHit { channel: number; row: number; cell: TrackerCell }
type Matches = (note: number) => boolean;

/** Every note of an instrument, channel by channel. A note without an instrument number plays the channel's last one. */
function* notesOf(pattern: Pattern | undefined, instrumentId: number | undefined): Generator<StepHit> {
  if (!pattern || instrumentId === undefined) return;
  for (const [channel, { rows }] of pattern.channels.entries()) {
    let playing = 0;
    for (let row = 0; row < Math.min(pattern.length, rows.length); row++) {
      const cell = rows[row];
      if (cell?.instrument) playing = cell.instrument;
      if (cell && playing === instrumentId && isPitchedNote(cell.note)) yield { channel, row, cell };
    }
  }
}

/** The notes that `matches` accepts, by row; the leftmost channel wins a row. */
function hitsOf(pattern: Pattern | undefined, instrumentId: number | undefined, matches: Matches): Map<number, StepHit> {
  const hits = new Map<number, StepHit>();
  for (const hit of notesOf(pattern, instrumentId)) if (!hits.has(hit.row) && matches(hit.cell.note)) hits.set(hit.row, hit);
  return hits;
}

/** Every note of the instrument on a page of the current pattern, for a panel that shows all voices at once. */
export function usePatternChart(instrumentId: number | undefined, page: number): { step: number; note: number }[] {
  const pattern = useTrackerStore((s) => s.patterns[s.currentPatternIndex]);
  return useMemo(() => [...notesOf(pattern, instrumentId)]
    .map(({ row, cell }) => ({ step: row - page * STEPS, note: cell.note }))
    .filter(({ step }) => step >= 0 && step < STEPS), [pattern, instrumentId, page]);
}

/** The channel a new note of the voice goes to: its own, else an unused one, else a new one. Null (and a notice) when there is none. */
function channelFor(row: number, instrumentId: number, matches: Matches): number | null {
  const { patterns, currentPatternIndex } = useTrackerStore.getState();
  const pattern = patterns[currentPatternIndex];
  const count = pattern.channels.length;
  const free = (channel: number): boolean => !pattern.channels[channel].rows[row]?.note;
  for (const p of [pattern, ...patterns]) {
    for (const { channel } of hitsOf(p, instrumentId, matches).values()) if (channel < count && free(channel)) return channel;
  }
  const cursor = useCursorStore.getState().cursor.channelIndex;
  for (let i = 1; i <= count; i++) {
    const channel = (cursor + i) % count;
    if (patterns.every((p) => !p.channels[channel]?.rows.some((cell) => cell?.note))) return channel;
  }
  if (channelCountIsFixed() || count >= Math.min(MAX_CHANNELS, getActiveFormatLimits()?.maxChannels ?? MAX_CHANNELS)) {
    notify.warning('No free channel for this voice. Clear a channel in the pattern first.');
    return null;
  }
  useTrackerStore.getState().addChannel();
  return useTrackerStore.getState().patterns[currentPatternIndex].channels.length > count ? count : null;
}

/** The current pattern's notes of one voice as pages of sixteen steps. Pass a stable `matches`. */
export function usePatternSteps(instrumentId: number | undefined, matches: Matches) {
  const pattern = useTrackerStore((s) => s.patterns[s.currentPatternIndex]);
  const [wanted, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil((pattern?.length ?? 0) / STEPS));
  const page = Math.min(wanted, pageCount - 1);
  const hits = useMemo(() => hitsOf(pattern, instrumentId, matches), [pattern, instrumentId, matches]);
  const rowOf = (step: number): number => page * STEPS + step;
  /** Change the step's note, or write one: `patch` must carry the note then. One undo entry. */
  const write = (step: number, patch: Partial<TrackerCell>): void => {
    const row = rowOf(step);
    if (instrumentId === undefined || !pattern || row >= pattern.length) return;
    const hit = hits.get(row);
    const channel = hit ? hit.channel : patch.note ? channelFor(row, instrumentId, matches) : null;
    if (channel === null) return;
    useTrackerStore.getState().setCell(channel, row, hit ? patch : { ...patch, instrument: instrumentId });
  };
  return {
    page, pageCount,
    setPage: (next: number) => setPage(Math.max(0, Math.min(pageCount - 1, next))),
    /** False past the end of the pattern. */
    exists: (step: number): boolean => rowOf(step) < (pattern?.length ?? 0),
    hitAt: (step: number): StepHit | undefined => hits.get(rowOf(step)),
    write,
    clear: (step: number): void => { if (hits.has(rowOf(step))) write(step, NO_NOTE); },
  };
}

export type StepState = 'off' | 'on' | 'second' | null;

/** The accessible name of a step key: "Step 5, Bass Drum, on". */
export const stepName = (row: number, voice: string, state: StepState, second: 'soft' | 'accent'): string =>
  `Step ${row + 1}, ${voice}, ${state === null ? 'past the end of the pattern' : state === 'second' ? second : state}`;

/**
 * Drum steps. A press goes off, on, then the machine's second strength, then off: `soft` is a volume column value
 * (left out where the song has no volume column), `accent` the accent flag. A null state lies past the pattern's end.
 */
export function usePanelSteps(instrumentId: number | undefined, voice: { note: number; matches: Matches }, second: 'soft' | 'accent' | null) {
  const { hitAt, exists, write, clear, page, pageCount, setPage } = usePatternSteps(instrumentId, voice.matches);
  const isSecond = (cell: TrackerCell): boolean => (second === 'accent' ? cellHasTd3Flag(cell, TD3_FLAG_ACCENT) : second === 'soft' && isSoft(cell.volume));
  const steps = Array.from({ length: STEPS }, (_, i): StepState => {
    const hit = hitAt(i);
    return hit ? (isSecond(hit.cell) ? 'second' : 'on') : exists(i) ? 'off' : null;
  });
  const press = (step: number): void => {
    const hit = hitAt(step);
    if (!hit) write(step, { note: voice.note });
    else if (isSecond(hit.cell) || !second) clear(step);
    else if (second === 'accent') write(step, td3FlagToggle(hit.cell, TD3_FLAG_ACCENT, 'flag1'));
    else if (hasVolumeColumn(activeSongCapabilities())) write(step, { volume: SOFT });
    else clear(step);
  };
  return { steps, press, page, pageCount, setPage };
}

/**
 * Shows the running step: the element with data-step-run="<0 to 15>" inside `root` gets opacity 1, the others 0. Written
 * to the elements once per frame, so a running song does not render the panel.
 */
export function useStepPlayhead(root: RefObject<Element | null>, page: number, active = true): void {
  const isPlaying = useTransportStore((s) => s.isPlaying);
  useEffect(() => {
    const el = root.current;
    if (!el || !active || !isPlaying) return;
    let shown = -1;
    const show = (step: number) => {
      if (step === shown) return;
      shown = step;
      for (const mark of el.querySelectorAll<SVGElement | HTMLElement>('[data-step-run]')) mark.style.opacity = mark.dataset.stepRun === String(step) ? '1' : '0';
    };
    let frame = 0;
    const tick = () => {
      const { state } = playheadStateNow();
      const elsewhere = state !== null && state.pattern !== useTrackerStore.getState().currentPatternIndex;
      const step = (state?.row ?? useTransportStore.getState().currentRow) - page * STEPS;
      show(!elsewhere && step >= 0 && step < STEPS ? step : -1);
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => { cancelAnimationFrame(frame); show(-1); };
  }, [root, page, active, isPlaying]);
}
