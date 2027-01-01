/**
 * Two patterns side by side in the tracker grid.
 *
 * The active pane IS the ordinary editor state: useTrackerStore.currentPatternIndex plus the cursor and
 * selection in useCursorStore. Every edit, key, copy, paste and undo therefore works on it with no knowledge of
 * panes. The other pane is `parked` here and only drawn; making it active swaps the two.
 *
 * Imports storeAccess instead of the stores, so the transport, cursor and tracker stores can import this one.
 */
import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import type { BlockSelection, CursorPosition, Pattern } from '@typedefs';
import { getCursorStoreRef, getTrackerStoreRef } from './storeAccess';

export type PaneIndex = 0 | 1;

/** What one pane shows. */
export interface PaneView {
  patternIndex: number;
  cursor: CursorPosition;
  selection: BlockSelection | null;
}

interface ParkedPane extends PaneView {
  /** Finds the pattern again after patterns were moved, added or deleted. */
  patternId: string | undefined;
}

interface SplitPatternState {
  /** The view switch. */
  open: boolean;
  /** The two panes are on screen (switch on, and the song uses the standard grid in the tracker view). */
  shown: boolean;
  stacked: boolean;
  active: PaneIndex;
  parked: ParkedPane | null;
  /** The pattern the play head is in, kept up to date by usePatternPlayback whether or not panes are shown. */
  playingPattern: number | null;
}

export const useSplitPatternStore = create<SplitPatternState>(() => ({
  open: false, shown: false, stacked: false, active: 0, parked: null, playingPattern: null,
}));

interface TrackerSlice {
  patterns: Pattern[];
  currentPatternIndex: number;
  setCurrentPattern: (index: number, fromReplayer?: boolean) => void;
}
interface CursorSlice {
  cursor: CursorPosition;
  selection: BlockSelection | null;
  moveCursorToRow: (row: number) => void;
}
const tracker = () => getTrackerStoreRef().getState() as TrackerSlice;
const cursorState = () => getCursorStoreRef().getState() as CursorSlice;
const split = () => useSplitPatternStore.getState();

const activeView = (): PaneView => {
  const { cursor, selection } = cursorState();
  return { patternIndex: tracker().currentPatternIndex, cursor, selection };
};

const park = (view: PaneView): ParkedPane => ({ ...view, patternId: tracker().patterns[view.patternIndex]?.id });

// The parked view keeps its identity until its inputs change: the grid compares cursors by reference.
let resolved: { parked: ParkedPane; patterns: Pattern[]; view: PaneView } | null = null;
function parkedView(parked: ParkedPane): PaneView {
  const { patterns } = tracker();
  if (resolved && resolved.parked === parked && resolved.patterns === patterns) return resolved.view;
  let patternIndex = parked.patternIndex;
  if (patterns[patternIndex]?.id !== parked.patternId) {
    const moved = patterns.findIndex((p) => p.id === parked.patternId);
    patternIndex = moved >= 0 ? moved : Math.max(0, Math.min(patternIndex, patterns.length - 1));
  }
  const pattern = patterns[patternIndex];
  const rowIndex = Math.max(0, Math.min(parked.cursor.rowIndex, (pattern?.length ?? 1) - 1));
  const channelIndex = Math.max(0, Math.min(parked.cursor.channelIndex, (pattern?.channels.length ?? 1) - 1));
  const same = rowIndex === parked.cursor.rowIndex && channelIndex === parked.cursor.channelIndex;
  const cursor = same ? parked.cursor
    : resolved?.view.cursor.rowIndex === rowIndex && resolved.view.cursor.channelIndex === channelIndex && resolved.parked === parked
      ? resolved.view.cursor : { ...parked.cursor, rowIndex, channelIndex };
  const view = { patternIndex, cursor, selection: parked.selection };
  resolved = { parked, patterns, view };
  return view;
}

// During a swap the three stores change one after the other; both panes keep showing their old view until all have.
let frozen: [PaneView, PaneView] | null = null;

/** What `pane` shows; no pane (every editor outside the split) means the ordinary editor state. */
export function paneView(pane?: PaneIndex): PaneView {
  if (pane === undefined) return activeView();
  if (frozen) return frozen[pane];
  const { open, active, parked } = split();
  return open && parked && pane !== active ? parkedView(parked) : activeView();
}

export function subscribePaneView(onChange: () => void): () => void {
  const unsubs = [
    getTrackerStoreRef().subscribe(onChange) as () => void,
    getCursorStoreRef().subscribe(onChange) as () => void,
    useSplitPatternStore.subscribe(onChange),
  ];
  return () => unsubs.forEach((u) => u());
}

/** One value of a pane's view, re-rendering only when it changes. `select` returns a primitive or a stored reference. */
export function usePaneView<T>(pane: PaneIndex | undefined, select: (view: PaneView) => T): T {
  const get = () => select(paneView(pane));
  // The same getter for a render without a browser (renderToStaticMarkup): React refuses the hook without one.
  return useSyncExternalStore(subscribePaneView, get, get);
}

/** Give `pane` the keyboard, cursor and selection. Playback is not touched. */
export function activatePane(pane: PaneIndex): void {
  const { open, active, parked } = split();
  if (!open || !parked || pane === active) return;
  const leaving = activeView();
  const entering = parkedView(parked);
  const parkedNow = park(leaving);
  frozen = pane === 0 ? [entering, leaving] : [leaving, entering];
  try {
    tracker().setCurrentPattern(entering.patternIndex, true);
    getCursorStoreRef().setState({ cursor: entering.cursor, selection: entering.selection });
  } finally {
    frozen = null;
  }
  useSplitPatternStore.setState({ active: pane, parked: parkedNow });
}

/** The view switch: opens the second pane on the next pattern, or closes the pane that is not active. */
export function setSplitOpen(open: boolean): void {
  if (open === split().open) return;
  if (!open) { useSplitPatternStore.setState({ open: false, active: 0, parked: null }); return; }
  const { patterns } = tracker();
  const now = activeView();
  const patternIndex = Math.max(0, Math.min(now.patternIndex + 1, patterns.length - 1));
  useSplitPatternStore.setState({
    open: true, active: 0,
    parked: park({ patternIndex, cursor: { ...now.cursor, rowIndex: 0 }, selection: null }),
  });
}

/** Close one pane; the other one stays as the ordinary editor. */
export function closePane(pane: PaneIndex): void {
  activatePane(pane === 0 ? 1 : 0);
  setSplitOpen(false);
}

/** Choose the pattern a pane shows. Playback goes on where it is. */
export function setPanePattern(pane: PaneIndex, patternIndex: number): void {
  const pattern = tracker().patterns[patternIndex];
  if (!pattern) return;
  const view = paneView(pane);
  if (view.patternIndex === patternIndex) return;
  const cursor = { ...view.cursor, rowIndex: Math.min(view.cursor.rowIndex, pattern.length - 1) };
  if (pane === split().active) {
    tracker().setCurrentPattern(patternIndex, true);
    getCursorStoreRef().setState({ cursor, selection: null });
  } else {
    useSplitPatternStore.setState({ parked: park({ patternIndex, cursor, selection: null }) });
  }
}

/** Scroll a pane to a row: the active pane moves the cursor, the other one only its own. */
export function movePaneToRow(pane: PaneIndex | undefined, row: number): void {
  const { open, active, parked } = split();
  if (pane === undefined || !open || !parked || pane === active) { cursorState().moveCursorToRow(row); return; }
  const view = parkedView(parked);
  if (row < 0 || row >= (tracker().patterns[view.patternIndex]?.length ?? 0)) return;
  useSplitPatternStore.setState({ parked: park({ ...view, cursor: { ...view.cursor, rowIndex: row } }) });
}

/** The play head is in the pattern `pane` shows. Always true outside the split. */
export function playheadInPane(pane?: PaneIndex): boolean {
  return pane === undefined || !split().shown || split().playingPattern === paneView(pane).patternIndex;
}

/** The play head may move the edit cursor: false while the active pane shows a pattern that is not playing. */
export function playheadOwnsCursor(): boolean {
  return playheadInPane(split().active);
}

/** Playback reached `patternIndex`. */
export function setPlayingPattern(patternIndex: number): void {
  if (split().playingPattern !== patternIndex) useSplitPatternStore.setState({ playingPattern: patternIndex });
}

/**
 * Playback moved to another pattern. With two panes both keep the pattern the user chose, so only the song
 * position advances here; false means one editor is shown and the caller moves it as usual.
 */
export function panesHoldTheirPatterns(position: number | null): boolean {
  if (!split().shown) return false;
  if (position !== null) {
    getTrackerStoreRef().setState((s: { currentPositionIndex: number; patternOrder: number[] }) => {
      if (position >= 0 && position < s.patternOrder.length) s.currentPositionIndex = position;
    });
  }
  return true;
}
