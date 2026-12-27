/** The one writer of a played note: the computer keyboard, MIDI and the pads of an instrument front all record through it. */
import { tingNotePatch } from '@engine/upRoughTing/upRoughTingKit';
import { isTd3LegatoSynth } from '@engine/td3Step';
import { tfmxTypedVolume } from '@/engine/tfmx/tfmxKeyNote';
import type { TrackerFormat } from '@/engine/TrackerReplayer';
import { limitedEntry, refuseNoteOff } from '@/hooks/useSongCapabilities';
import { validateEdit } from '@/lib/import/formatConstraints';
import { useCursorStore } from '@stores/useCursorStore';
import { useEditorStore } from '@stores/useEditorStore';
import { useFormatStore } from '@stores/useFormatStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { notify } from '@stores/useNotificationStore';
import { playheadOwnsCursor } from '@stores/useSplitPatternStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useTransportStore } from '@stores/useTransportStore';
import type { TrackerCell } from '@typedefs';
import { columnPatchAt } from './columnPatchAt';
import { planNoteEntry, type EntryPlan } from './formatEntryPlan';
import { windowHandlerWritesCells } from './formatModeKeyOwnership';
import { getColumnField } from './noteColumns';

/** In a format editor mode the view's own handler writes cells (P14); every other player only jams. */
export const windowMayWrite = (): boolean => windowHandlerWritesCells(useFormatStore.getState().editorMode);

/** The song plays in the pane of the cursor: a note goes to the row that sounds, else to the cursor. */
export const recordsAtPlayhead = (): boolean => useTransportStore.getState().isPlaying && playheadOwnsCursor();

/** Where a note played now goes in the shown pattern. */
export function planNow(cursorRow = useCursorStore.getState().cursor.rowIndex): EntryPlan {
  const { patterns, currentPatternIndex } = useTrackerStore.getState();
  const { editStep, recQuantEnabled, recQuantRes } = useEditorStore.getState();
  return planNoteEntry({
    recordMode: true, // callers record only in edit/record mode
    isPlaying: recordsAtPlayhead(),
    cursorRow,
    playbackRow: useTransportStore.getState().currentRow,
    editStep,
    numRows: patterns[currentPatternIndex]?.length ?? 0,
    recQuantEnabled,
    recQuantRes,
  });
}

/** The channel a note played now records in: the cursor's, or with multi-channel record the next free one while the song plays. */
export function recordChannel(): number {
  const { multiRecEnabled, recordMode } = useEditorStore.getState();
  return multiRecEnabled && recordMode && useTransportStore.getState().isPlaying
    ? useTrackerStore.getState().findBestChannel() : useCursorStore.getState().cursor.channelIndex;
}

export interface RecordedNote {
  /** note value of the grid */
  note: number;
  instrumentId: number | null;
  channel: number;
  row: number;
  noteColumn: number;
  /** value of the volume column; none leaves the column alone */
  volume?: number;
  /** none: the shown pattern */
  patternIndex?: number;
  /** Up Rough Ting: the note is the pad itself also with Keys on (a pad of the desktop view) */
  tingPad?: boolean;
}

let lastWarning = ''; // the same format warning is told once

/** Writes the note with everything that belongs to it. False when the format cannot hold it. The caller moves the cursor. */
export function recordNote({ note, instrumentId, channel, row, noteColumn, volume, patternIndex, tingPad }: RecordedNote): boolean {
  if (limitedEntry('note', note) === null) return false;
  const tracker = useTrackerStore.getState();
  const editor = useEditorStore.getState();
  const format = useFormatStore.getState();

  if (editor.insertMode && !recordsAtPlayhead()) tracker.insertRow(channel, row);

  const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
  const index = patternIndex ?? tracker.currentPatternIndex;
  const pattern = useTrackerStore.getState().patterns[index];
  const cell = pattern?.channels[channel]?.rows[row];
  // A TFMX note always has a volume, and an empty cell's 0 is the quietest: a new note gets the one its key sounded with
  const macro = (instrument?.metadata as { tfmxMacroIndex?: number } | undefined)?.tfmxMacroIndex;
  const newTfmxNote = macro !== undefined && !!cell && !getColumnField(cell, noteColumn, 'note') && !getColumnField(cell, noteColumn, 'volume');
  const typedVolume = volume ?? (newTfmxNote ? tfmxTypedVolume(format.tfmxNative, macro) * 4 : undefined);
  // Up Rough Ting in Keys mode: the cell holds the pad as its note and the played key as effect K
  const ting = instrument?.synthType === 'UpRoughTing' ? tingNotePatch(instrument.upRoughTing ?? {}, note, cell?.effTyp, tingPad) : null;
  const patch: Partial<TrackerCell> = {
    ...ting,
    ...columnPatchAt(channel, row, noteColumn, {
      note: ting?.note ?? note,
      ...(format.uadePatternLayout?.instrumentRows ? {} : { instrument: instrumentId ?? undefined }),
      ...(typedVolume !== undefined ? { volume: typedVolume } : {}),
    }, index),
  };
  if (patternIndex === undefined) tracker.setCell(channel, row, patch);
  else tracker.setCell(channel, row, patch, patternIndex);

  // Format constraint validation: warn if the edit exceeds the limits of the source format
  const fmt = pattern?.importMetadata?.sourceFormat as TrackerFormat | undefined;
  if (fmt && fmt !== 'XM' && fmt !== 'MOD') {
    const [warning] = validateEdit(fmt, channel, note, instrumentId ?? undefined, 0);
    if (warning && warning !== lastWarning) {
      lastWarning = warning;
      notify.warning(warning);
    }
  }

  // A 303 note shows its flag columns
  if (instrument && isTd3LegatoSynth(instrument.synthType)) {
    const vis = editor.columnVisibility;
    if (!vis.flag1 || !vis.flag2 || !vis.flag3 || !vis.flag4) editor.setColumnVisibility({ flag1: true, flag2: true, flag3: true, flag4: true });
  }
  return true;
}

export const NOTE_OFF = 97;

export interface Place { pattern: number; row: number }
export interface Written extends Place { channel: number; note: number }

export const cellAt = (p: Place, channel: number) => useTrackerStore.getState().patterns[p.pattern]?.channels[channel]?.rows[p.row];

/** A row counted from the start of the shown pattern; past its end it is in the pattern that plays next. */
export function placeOf(row: number): Place {
  const { patterns, currentPatternIndex: now, patternOrder, currentPositionIndex: at } = useTrackerStore.getState();
  const length = patterns[now]?.length ?? 0;
  if (row < length) return { pattern: now, row };
  // shortcut: a jump or break command is not followed, and a bar cut short by the pattern end starts at row 0; read the replayer when that is reported
  const next = useTransportStore.getState().isLooping || patternOrder[at] !== now ? now : patternOrder[(at + 1) % patternOrder.length];
  return { pattern: next, row: 0 };
}

/** Ends a written note in its own channel, at the row that sounds or at the cursor. The keyboard, MIDI and the pads all end their notes with it. */
export function writeOff(w: Written, noteColumn = 0): void {
  const plan = planNow();
  if (!plan.write || refuseNoteOff()) return;
  let to: Place = { pattern: useTrackerStore.getState().currentPatternIndex, row: plan.row };
  if (recordsAtPlayhead()) {
    const { recQuantEnabled, recQuantRes } = useEditorStore.getState();
    const early = w.row - to.row; // record quantize can put the note after the row that sounds
    if (w.pattern === to.pattern && early >= 0 && early < (recQuantEnabled ? Math.max(1, recQuantRes) : 1)) to = placeOf(w.row + 1);
  }
  const cell = cellAt(to, w.channel), there = (cell && getColumnField(cell, noteColumn, 'note')) ?? 0;
  // a note in that cell ends this one by itself
  if (there === 0 || there >= NOTE_OFF) {
    useTrackerStore.getState().setCell(w.channel, to.row, columnPatchAt(w.channel, to.row, noteColumn, { note: NOTE_OFF }, to.pattern), to.pattern);
  }
  if (plan.nextCursorRow !== null) useCursorStore.getState().moveCursorToRow(plan.nextCursorRow);
}
