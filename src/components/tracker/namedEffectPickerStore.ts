/**
 * namedEffectPickerStore - opens the command list of a pattern cell whose effect column is written by name
 * (effectNotation 'named'; the list itself is NamedEffectPicker).
 */
import { create } from 'zustand';
import { useCursorStore, useTrackerStore } from '@stores';
import { effectNotationOf } from '@/lib/tracker/effectNotation';

interface NamedEffectPickerState { open: boolean; typed: string; channelIndex: number; rowIndex: number; /** The effect column of the cell, 0 = the first. */ column: number; opened: number }

export const useNamedEffectPicker = create<NamedEffectPickerState>(() => ({ open: false, typed: '', channelIndex: 0, rowIndex: 0, column: 0, opened: 0 }));

/**
 * Opens the list on the cell under the cursor when the cursor is in a named effect column; `typed` is the key that opened it.
 * False (and nothing opens) anywhere else, so callers fall through to what the key or click did before.
 */
export function openNamedEffectPicker(typed = ''): boolean {
  const { cursor } = useCursorStore.getState();
  const { patterns, currentPatternIndex } = useTrackerStore.getState();
  if (cursor.columnType !== 'effTyp' || effectNotationOf(patterns[currentPatternIndex]?.channels[cursor.channelIndex]?.channelMeta) !== 'named') return false;
  useNamedEffectPicker.setState((s) => ({ open: true, typed, channelIndex: cursor.channelIndex, rowIndex: cursor.rowIndex, column: cursor.noteColumnIndex ?? 0, opened: s.opened + 1 }));
  return true;
}

export const closeNamedEffectPicker = (): void => useNamedEffectPicker.setState({ open: false });
