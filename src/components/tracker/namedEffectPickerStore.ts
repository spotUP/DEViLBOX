/**
 * namedEffectPickerStore - opens the command list of a pattern cell whose effect column is written by name
 * (effectNotation 'named'; the list itself is NamedEffectPicker).
 */
import { create } from 'zustand';
import { useCursorStore, useTrackerStore } from '@stores';
import { effectNotationOf } from '@/lib/tracker/effectNotation';

interface NamedEffectPickerState { open: boolean; typed: string; channelIndex: number; rowIndex: number; opened: number }

export const useNamedEffectPicker = create<NamedEffectPickerState>(() => ({ open: false, typed: '', channelIndex: 0, rowIndex: 0, opened: 0 }));

/**
 * Opens the list on the cell under the cursor when the cursor is in a named effect column; `typed` is the key that opened it.
 * False (and nothing opens) anywhere else, so callers fall through to what the key or click did before.
 */
export function openNamedEffectPicker(typed = ''): boolean {
  const { cursor } = useCursorStore.getState();
  const { patterns, currentPatternIndex } = useTrackerStore.getState();
  // shortcut: the list writes the first command only, so it opens there only; give it the column when extra columns need the list.
  if (cursor.columnType !== 'effTyp' || (cursor.noteColumnIndex ?? 0) > 0 || effectNotationOf(patterns[currentPatternIndex]?.channels[cursor.channelIndex]?.channelMeta) !== 'named') return false;
  useNamedEffectPicker.setState((s) => ({ open: true, typed, channelIndex: cursor.channelIndex, rowIndex: cursor.rowIndex, opened: s.opened + 1 }));
  return true;
}

export const closeNamedEffectPicker = (): void => useNamedEffectPicker.setState({ open: false });
