/**
 * Hively cell edits - ONE write path for the Hively view (keys, paste, transpose, clear).
 *
 * The cells the Hively view draws are `hivelyNative.tracks` (a pool of tracks shared by positions; the
 * lossless model the exporter writes). The tracker store's patterns are the replayer-side projection of the
 * same data (one pattern per position, typed track notes as HivelyTracker shows them, effects mapped onto XM columns;
 * the per-position transpose stays in the position list and is applied at play time).
 * An edit writes the native step and then projects it into EVERY position whose channel plays that track
 * (hivelyStepToCell, the importer's own projection), so the view, the export and the engine's grid agree.
 * Before this the Hively view had no write path at all: record-mode keys wrote the tracker pattern
 * and the view kept drawing the untouched native tracks (owner 2026-10-07, amanda.ahx).
 */
import { useFormatStore } from '@stores/useFormatStore';
import { useTrackerStore, withoutHivelyWriteBack } from '@stores/useTrackerStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { hivelyStepToCell } from '@/lib/import/formats/HivelyParser';
import type { HivelyNativeStep } from '@/types/tracker';
import type { OnCellChange } from '@/components/shared/format-editor-types';
import { limitedEntry } from '@/hooks/useSongCapabilities';
import { HIVELY_CELL_NOTE_OFFSET, hivelyNoteFromCell } from '@/lib/amiga/periodNotes';

/** The native step update a column value means (fx columns pack effect << 8 | parameter). */
export function hivelyStepUpdate(columnKey: string, value: number): Partial<HivelyNativeStep> | null {
  switch (columnKey) {
    case 'note': return { note: value };
    case 'instrument': return { instrument: value };
    case 'fx1': return { fx: (value >> 8) & 0xF, fxParam: value & 0xFF };
    case 'fx2': return { fxb: (value >> 8) & 0xF, fxbParam: value & 0xFF };
    default: return null;
  }
}

/**
 * Project rows of one native track into the tracker grid: every position whose channel plays the track
 * (the importer's projection, hivelyStepToCell). `rows` defaults to every row of the track.
 */
export function projectHivelyTrack(trackIdx: number, rows?: readonly number[]): void {
  const native = useFormatStore.getState().hivelyNative;
  const track = native?.tracks[trackIdx];
  if (!native || !track) return;
  const tracker = useTrackerStore.getState();
  const rowList = rows ?? track.steps.map((_, r) => r);
  withoutHivelyWriteBack(() => native.positions.forEach((pos, p) => {
    for (let ch = 0; ch < native.channels; ch++) {
      if (pos.track[ch] !== trackIdx) continue;
      for (const r of rowList) {
        const step = track.steps[r];
        if (step) tracker.setCell(ch, r, hivelyStepToCell(step), p);
      }
    }
  }));
}

/**
 * Hand rows of a native track to the running Hively tune (G24): the engine's own memory write (hively_set_track_step), so the
 * edit is heard the next time the song reaches the step, with no restart. No engine running, nothing to do: the next play loads the
 * edited module.
 */
function pushHivelyTrackToEngine(trackIdx: number, rows?: readonly number[]): void {
  const track = useFormatStore.getState().hivelyNative?.tracks[trackIdx];
  if (!track) return;
  void import('@/engine/hively/HivelyEngine').then(({ HivelyEngine }) => {
    if (!HivelyEngine.hasInstance()) return;
    const engine = HivelyEngine.getInstance();
    for (const r of rows ?? track.steps.map((_, i) => i)) {
      const st = track.steps[r];
      if (st) engine.setTrackStep(trackIdx, r, st.note, st.instrument, st.fx, st.fxParam, st.fxb, st.fxbParam);
    }
  });
}

/**
 * Edit one cell of the position shown by the view: channel `channelIdx`, row `rowIdx`, column `columnKey`.
 * `instrument` goes into the same step (one undo entry).
 */
export function editHivelyCell(position: number, channelIdx: number, rowIdx: number, columnKey: string, value: number, instrument?: number): void {
  const fmt = useFormatStore.getState();
  const native = fmt.hivelyNative;
  // Format limits (note range, no note-off, instrument count), same gate as tracker keys. FX params stay raw: C 0x50-0xE0 is master volume.
  const field = columnKey === 'note' ? 'note' : columnKey === 'instrument' ? 'instrument' : null;
  // The gate speaks grid notes; the step stores the native byte.
  const gated = field === 'note' && value > 0 ? value + HIVELY_CELL_NOTE_OFFSET : value;
  if (field && limitedEntry(field, gated) === null) return;
  const update = hivelyStepUpdate(columnKey, value);
  const trackIdx = native?.positions[position]?.track[channelIdx];
  if (!native || !update || trackIdx === undefined || trackIdx < 0 || !native.tracks[trackIdx]?.steps[rowIdx]) return;
  fmt.setHivelyTrackStep(trackIdx, rowIdx, instrument === undefined ? update : { ...update, instrument });
  projectHivelyTrack(trackIdx, [rowIdx]);
  pushHivelyTrackToEngine(trackIdx, [rowIdx]);
}

/** Write a tracker-grid note: the native byte, or the gate's refusal when the format cannot hold it (never a silent clear). */
export function editHivelyGridNote(position: number, channelIdx: number, rowIdx: number, cellNote: number): void {
  const note = hivelyNoteFromCell(cellNote);
  if (note === null) limitedEntry('note', cellNote);
  else editHivelyCell(position, channelIdx, rowIdx, 'note', note);
}

/**
 * Edit one channel of one song position (the position matrix): the track it plays or its transpose.
 * The tracker grid holds one pattern per position (typed track notes), so the position's channel is
 * projected again from its (new) track; without that the song looked unedited and the next play loaded the
 * module as opened (owner 2026-11-03: "my matrix edits look like they change the pattern but pressing play
 * plays the unchanged song"). The running tune gets the same position (hively_set_position).
 */
export function editHivelyPosition(position: number, channelIdx: number, columnKey: 'track' | 'transpose', value: number): void {
  const fmt = useFormatStore.getState();
  if (!fmt.hivelyNative?.positions[position]) return;
  fmt.setHivelyPositionCell(position, channelIdx, columnKey, value);
  const native = useFormatStore.getState().hivelyNative;
  const pos = native?.positions[position];
  const track = pos ? native?.tracks[pos.track[channelIdx]] : undefined;
  if (!pos || !track) return;
  const transpose = pos.transpose[channelIdx] ?? 0;
  const tracker = useTrackerStore.getState();
  withoutHivelyWriteBack(() => track.steps.forEach((step, r) => tracker.setCell(channelIdx, r, hivelyStepToCell(step), position)));
  void import('@/engine/hively/HivelyEngine').then(({ HivelyEngine }) => {
    if (HivelyEngine.hasInstance()) HivelyEngine.getInstance().setPosition(position, channelIdx, pos.track[channelIdx], transpose);
  });
}

/** Undo / redo the last native step edit and project the track it touched. Returns false when there was nothing. */
export function undoHively(): boolean {
  const fmt = useFormatStore.getState();
  const entry = fmt.hivelyUndoStack[fmt.hivelyUndoStack.length - 1];
  if (!entry) return false;
  fmt.undoHivelyTrackStep();
  projectHivelyTrack(entry.trackIndex, [entry.stepIndex]);
  pushHivelyTrackToEngine(entry.trackIndex, [entry.stepIndex]);
  return true;
}
export function redoHively(): boolean {
  const fmt = useFormatStore.getState();
  const entry = fmt.hivelyRedoStack[fmt.hivelyRedoStack.length - 1];
  if (!entry) return false;
  fmt.redoHivelyTrackStep();
  projectHivelyTrack(entry.trackIndex, [entry.stepIndex]);
  pushHivelyTrackToEngine(entry.trackIndex, [entry.stepIndex]);
  return true;
}

/** Insert / delete a row of a native track (every later row moves) and project the whole track. */
export function insertHivelyRow(trackIdx: number, rowIdx: number): void {
  useFormatStore.getState().insertHivelyTrackRow(trackIdx, rowIdx);
  projectHivelyTrack(trackIdx);
  pushHivelyTrackToEngine(trackIdx);
}
export function deleteHivelyRow(trackIdx: number, rowIdx: number): void {
  useFormatStore.getState().deleteHivelyTrackRow(trackIdx, rowIdx);
  projectHivelyTrack(trackIdx);
  pushHivelyTrackToEngine(trackIdx);
}

const EMPTY_HIVELY_STEP: HivelyNativeStep = { note: 0, instrument: 0, fx: 0, fxParam: 0, fxb: 0, fxbParam: 0 };

/**
 * HivelyTracker's track buffer (gui.c Shift+F3/F4/F5): a whole track, separate from the canvas selection clipboard.
 * The canvas copy reads the selection state, which is stale when a key selects and copies in the same event.
 */
let hivelyTrackBuffer: HivelyNativeStep[] | null = null;

/** Write `steps` into native track `trackIdx` (only rows that change, so undo holds no empty entries). */
function writeHivelyTrack(trackIdx: number, steps: readonly HivelyNativeStep[]): void {
  const fmt = useFormatStore.getState();
  const track = fmt.hivelyNative?.tracks[trackIdx];
  if (!track) return;
  const rows: number[] = [];
  track.steps.forEach((old, r) => {
    const st = steps[r] ?? EMPTY_HIVELY_STEP;
    if ((Object.keys(st) as (keyof HivelyNativeStep)[]).every((k) => old[k] === st[k])) return;
    fmt.setHivelyTrackStep(trackIdx, r, { ...st });
    rows.push(r);
  });
  projectHivelyTrack(trackIdx, rows);
  pushHivelyTrackToEngine(trackIdx, rows);
}

/** Shift+F4 copy / Shift+F3 cut the whole track `trackIdx` to the track buffer (gui.c gui_copyregion). */
export function copyHivelyTrack(trackIdx: number, cut = false): void {
  const track = useFormatStore.getState().hivelyNative?.tracks[trackIdx];
  if (!track) return;
  hivelyTrackBuffer = track.steps.map((s) => ({ ...s }));
  if (cut) writeHivelyTrack(trackIdx, []);
}

/** Shift+F5: paste the track buffer over track `trackIdx` (gui.c gui_paste). Empty buffer, nothing. */
export function pasteHivelyTrack(trackIdx: number): void {
  if (hivelyTrackBuffer) writeHivelyTrack(trackIdx, hivelyTrackBuffer);
}

/**
 * The view's `onFormatCellChange` for the position it shows. A typed note takes the selected instrument with it, as
 * HivelyTracker writes both (gui.c UNT_STP_NOTEANDINS): the replayer starts no voice for a step with instrument 0.
 */
export function hivelyCellChangeFor(position: number): OnCellChange {
  return (channelIdx, rowIdx, columnKey, value, typed) => {
    const selected = typed && columnKey === 'note' ? useInstrumentStore.getState().currentInstrumentId : null;
    const instrument = selected ? limitedEntry('instrument', selected) : null;
    editHivelyCell(position, channelIdx, rowIdx, columnKey, value, instrument ?? undefined);
  };
}
