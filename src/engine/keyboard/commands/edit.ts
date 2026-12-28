/**
 * Edit Commands - Pattern editing operations
 */

import { columnPatchAt } from '@/lib/tracker/columnPatchAt';
import { namedClearPatch } from '@/lib/tracker/namedEffectColumn';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useEditorStore } from '@stores/useEditorStore';
import { useCursorStore } from '@/stores/useCursorStore';
import { useUIStore } from '@stores/useUIStore';

/**
 * Clear the field under the cursor, in every keyboard scheme (Delete and Backspace).
 * Note column: note + instrument (FT2 Del, PT Del, OpenMPT IT-style Del all do this).
 * Instrument / volume column: that field only. Effect column: that slot's type + param.
 * Never touches the volume column or effect commands unless the cursor is on them.
 */
export function clearFieldAtCursor(): void {
  const { cursor } = useCursorStore.getState();
  const { setCell } = useTrackerStore.getState();
  const ch = cursor.channelIndex;
  const row = cursor.rowIndex;
  const nci = cursor.noteColumnIndex ?? 0;
  const { patterns, currentPatternIndex } = useTrackerStore.getState();
  // A named channel (Amiga Hybrid): the whole command of the effect column the cursor is in.
  const named = namedClearPatch(patterns[currentPatternIndex]?.channels[ch], cursor.columnType, nci, row);
  if (named) setCell(ch, row, named);
  else switch (cursor.columnType) {
    case 'note': setCell(ch, row, columnPatchAt(ch, row, nci, { note: 0, instrument: 0 })); break;
    case 'instrument': setCell(ch, row, columnPatchAt(ch, row, nci, { instrument: 0 })); break;
    case 'volume': setCell(ch, row, columnPatchAt(ch, row, nci, { volume: 0 })); break;
    case 'effTyp': case 'effParam': setCell(ch, row, { effTyp: 0, eff: 0, effect: '' }); break;
    case 'effTyp2': case 'effParam2': setCell(ch, row, { effTyp2: 0, eff2: 0, effect2: '' }); break;
    case 'probability': setCell(ch, row, { probability: undefined }); break;
    case 'mixPan': case 'sendA': case 'sendB': setCell(ch, row, { [cursor.columnType]: undefined }); break;
    default: setCell(ch, row, { [cursor.columnType]: 0 });
  }
}

/** Clear note, instrument, volume and every effect column of the cursor channel on this row (Shift+Backspace). */
/** Move the cursor down by the edit step (wraps at pattern end). No-op when the edit step is 0. */
export function advanceByEditStep(): void {
  const editStep = useEditorStore.getState().editStep;
  if (editStep <= 0) return;
  const ts = useTrackerStore.getState();
  const pattern = ts.patterns[ts.currentPatternIndex];
  if (!pattern) return;
  const { cursor } = useCursorStore.getState();
  useCursorStore.getState().moveCursorToRow((cursor.rowIndex + editStep) % pattern.length);
}

/** Shift+Backspace: clear note + all commands of the cell, then move on by the edit step. */
export function clearCellAtCursor(): boolean {
  const { cursor } = useCursorStore.getState();
  useTrackerStore.getState().clearCell(cursor.channelIndex, cursor.rowIndex);
  advanceByEditStep();
  return true;
}

/** Backspace: clear the field under the cursor, then move on by the edit step in every scheme. */
export function backspaceField(): boolean {
  clearFieldAtCursor();
  advanceByEditStep();
  return true;
}

/** Delete / Backspace: clear the field under the cursor, then advance if the scheme says so. */
export function deleteNote(): boolean {
  clearFieldAtCursor();
  if (useEditorStore.getState().activeBehavior.advanceOnDelete) advanceByEditStep();
  return true;
}

/**
 * Delete row and pull up remaining rows
 */
export function deleteAndPull(): boolean {
  const { cursor } = useCursorStore.getState();
  const { deleteRow } = useTrackerStore.getState();
  deleteRow(cursor.channelIndex, cursor.rowIndex);
  useUIStore.getState().setStatusMessage('Row deleted', false, 1000);
  return true;
}

/**
 * Insert empty row at cursor (push down)
 */
export function insertRow(): boolean {
  const { cursor } = useCursorStore.getState();
  const { insertRow: insert } = useTrackerStore.getState();
  insert(cursor.channelIndex, cursor.rowIndex);
  useUIStore.getState().setStatusMessage('Row inserted', false, 1000);
  return true;
}

/**
 * Toggle edit/record mode
 */
export function toggleEditMode(): boolean {
  const store = useEditorStore.getState();
  store.toggleRecordMode();
  const newMode = useEditorStore.getState().recordMode;
  useUIStore.getState().setStatusMessage(newMode ? 'Edit mode ON' : 'Edit mode OFF', false, 1000);
  return true;
}

/**
 * Clear entire pattern
 */
export function clearPattern(): boolean {
  useTrackerStore.getState().clearPattern();
  useUIStore.getState().setStatusMessage('Pattern cleared', false, 1000);
  return true;
}

/**
 * Clear current channel
 */
export function clearChannel(): boolean {
  const { cursor } = useCursorStore.getState();
  const { clearChannel: clear } = useTrackerStore.getState();
  clear(cursor.channelIndex);
  useUIStore.getState().setStatusMessage(`Channel ${cursor.channelIndex + 1} cleared`, false, 1000);
  return true;
}

/**
 * Set current octave (0-9)
 * Creates factory functions for each octave
 */
function createSetOctaveCommand(octave: number) {
  return function(): boolean {
    useEditorStore.getState().setCurrentOctave(octave);
    useUIStore.getState().setStatusMessage(`Octave ${octave}`, false, 1000);
    return true;
  };
}

export const setOctave0 = createSetOctaveCommand(0);
export const setOctave1 = createSetOctaveCommand(1);
export const setOctave2 = createSetOctaveCommand(2);
export const setOctave3 = createSetOctaveCommand(3);
export const setOctave4 = createSetOctaveCommand(4);
export const setOctave5 = createSetOctaveCommand(5);
export const setOctave6 = createSetOctaveCommand(6);
export const setOctave7 = createSetOctaveCommand(7);
export const setOctave8 = createSetOctaveCommand(8);
export const setOctave9 = createSetOctaveCommand(9);

/**
 * Set edit step (0-16)
 */
function createSetStepCommand(step: number) {
  return function(): boolean {
    useEditorStore.getState().setEditStep(step);
    useUIStore.getState().setStatusMessage(`Edit step ${step}`, false, 1000);
    return true;
  };
}

export const setStep0 = createSetStepCommand(0);
export const setStep1 = createSetStepCommand(1);
export const setStep2 = createSetStepCommand(2);
export const setStep3 = createSetStepCommand(3);
export const setStep4 = createSetStepCommand(4);
export const setStep5 = createSetStepCommand(5);
export const setStep6 = createSetStepCommand(6);
export const setStep7 = createSetStepCommand(7);
export const setStep8 = createSetStepCommand(8);
export const setStep9 = createSetStepCommand(9);
export const setStep10 = createSetStepCommand(10);
export const setStep11 = createSetStepCommand(11);
export const setStep12 = createSetStepCommand(12);
export const setStep13 = createSetStepCommand(13);
export const setStep14 = createSetStepCommand(14);
export const setStep15 = createSetStepCommand(15);
export const setStep16 = createSetStepCommand(16);

/**
 * Increase edit step by 1
 */
export function increaseStep(): boolean {
  const { editStep, setEditStep } = useEditorStore.getState();
  const newStep = Math.min(16, editStep + 1);
  setEditStep(newStep);
  useUIStore.getState().setStatusMessage(`Edit step ${newStep}`, false, 1000);
  return true;
}

/**
 * Decrease edit step by 1
 */
export function decreaseStep(): boolean {
  const { editStep, setEditStep } = useEditorStore.getState();
  const newStep = Math.max(0, editStep - 1);
  setEditStep(newStep);
  useUIStore.getState().setStatusMessage(`Edit step ${newStep}`, false, 1000);
  return true;
}

/**
 * Toggle insert mode (IT-style: insert vs overwrite)
 */
export function toggleInsertMode(): boolean {
  const store = useEditorStore.getState();
  store.toggleInsertMode();
  const newMode = useEditorStore.getState().insertMode;
  useUIStore.getState().setStatusMessage(newMode ? 'INSERT mode' : 'OVERWRITE mode', false, 1000);
  return true;
}

/**
 * Advance cursor to next row (ProTracker: Enter in edit mode)
 */
export function advanceToNextRow(): boolean {
  useCursorStore.getState().moveCursor('down');
  return true;
}

/**
 * IT mask toggle — comma key toggles mask bit based on cursor column.
 * In IT, this controls which columns are included in copy/paste operations.
 */
export function toggleMaskAtCursor(): boolean {
  const { cursor } = useCursorStore.getState();
  const { MASK_INSTRUMENT, MASK_VOLUME, MASK_EFFECT, MASK_EFFECT2 } = await_masks();
  const store = useEditorStore.getState();

  let bit: number | null = null;
  let label = '';
  if (cursor.columnType === 'instrument') {
    bit = MASK_INSTRUMENT; label = 'Instrument';
  } else if (cursor.columnType === 'volume') {
    bit = MASK_VOLUME; label = 'Volume';
  } else if (cursor.columnType === 'effTyp' || cursor.columnType === 'effParam') {
    bit = MASK_EFFECT; label = 'Effect';
  } else if (cursor.columnType === 'effTyp2' || cursor.columnType === 'effParam2') {
    bit = MASK_EFFECT2; label = 'Effect2';
  }

  if (bit !== null) {
    store.toggleMaskBit('copy', bit);
    store.toggleMaskBit('paste', bit);
    const isOn = (store.copyMask & bit) !== 0;
    useUIStore.getState().setStatusMessage(`${label} mask ${isOn ? 'OFF' : 'ON'}`, false, 1000);
  }
  return true;
}

// Helper to import mask constants without circular deps
function await_masks() {
  // Re-exported from useEditorStore
  return { MASK_INSTRUMENT: 1 << 1, MASK_VOLUME: 1 << 2, MASK_EFFECT: 1 << 3, MASK_EFFECT2: 1 << 4 };
}

/**
 * PT effect macro: store current row's effect to a macro slot (0-9)
 */
export function storeEffectMacro(slot: number): boolean {
  const { cursor } = useCursorStore.getState();
  const ts = useTrackerStore.getState();
  const pattern = ts.patterns[ts.currentPatternIndex];
  const cell = pattern.channels[cursor.channelIndex]?.rows[cursor.rowIndex];
  if (!cell) return true;

  const store = useEditorStore.getState();
  if (!store.effectMacros) return true;
  store.setEffectMacro(slot, cell.effTyp || 0, cell.eff || 0);
  useUIStore.getState().setStatusMessage(`Effect macro ${slot} stored: ${cell.effect || '---'}`, false, 1000);
  return true;
}

/**
 * PT effect macro: recall stored effect from a macro slot (0-9)
 */
export function recallEffectMacro(slot: number): boolean {
  const { cursor } = useCursorStore.getState();
  const store = useEditorStore.getState();
  if (!store.effectMacros) return true;

  const macro = store.getEffectMacro(slot);
  if (!macro) return true;

  const effChar = macro.effTyp < 10 ? macro.effTyp.toString() : String.fromCharCode(55 + macro.effTyp);
  const effectString = effChar + macro.eff.toString(16).padStart(2, '0').toUpperCase();

  useTrackerStore.getState().setCell(cursor.channelIndex, cursor.rowIndex, {
    effTyp: macro.effTyp,
    eff: macro.eff,
    effect: effectString,
  });
  useUIStore.getState().setStatusMessage(`Effect macro ${slot} recalled: ${effectString}`, false, 1000);
  return true;
}
