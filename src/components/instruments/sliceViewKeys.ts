/**
 * Slice view keys: the hotkey maps of the Beat Slicer and the Delete / Backspace decision.
 * Pure data and logic, shared by the slicer hook, its context menu and the sample editor.
 */
import type { SliceEdge } from '../../lib/audio/sliceMarkerEdit';

/** Audition keys, slice 1 first. */
export const SLICE_KEYS = '1234567890qwertyuiopasdfghjkl';

/** Nudge keys for the selected slice, by key position (works on every layout, no AltGr):
 *  the , . keys move its start 1 ms, the two keys right of P move its end; Shift steps 1 sample. */
export const NUDGE_KEYS: Record<string, [SliceEdge, number]> = {
  Comma: ['start', -1], Period: ['start', 1], BracketLeft: ['end', -1], BracketRight: ['end', 1],
};

/** Labels for the nudge keys as a US layout prints them (menus show these next to the action). */
export const NUDGE_KEY_LABELS: Record<SliceEdge, [earlier: string, later: string]> = {
  start: [',', '.'], end: ['[', ']'],
};

/** Selected slice: Z / X zoom to its start / end marker, V plays its start, C its tail (none are slice keys). */
export const EDGE_ACTION_KEYS: Record<string, 'zoomStart' | 'zoomEnd' | 'playStart' | 'playTail'> = {
  z: 'zoomStart', x: 'zoomEnd', v: 'playStart', c: 'playTail',
};

/** Physical key codes of SLICE_KEYS, same order: Shift + these audition slices 30 and up on every layout. */
const SLICE_CODES = [...SLICE_KEYS].map((k) => (k >= '0' && k <= '9' ? `Digit${k}` : `Key${k.toUpperCase()}`));

/**
 * The slice a key audition plays, or -1 (the key then falls through untouched).
 * Plain key: slices 1-29 by the typed character, as before. Shift + the same keys, matched by
 * position (e.code, so Shift+digit works on every layout): slices 30-58. Range check is the caller's.
 */
export function sliceKeyIndex(e: { key: string; code: string; shiftKey: boolean }): number {
  if (e.shiftKey) {
    const i = SLICE_CODES.indexOf(e.code);
    return i < 0 ? -1 : SLICE_KEYS.length + i;
  }
  return e.key.length === 1 ? SLICE_KEYS.indexOf(e.key.toLowerCase()) : -1;
}

/** The audition key of slice `index` for display ("Q", "Shift+1"), or undefined past the last key. */
export function sliceKeyLabel(index: number): string | undefined {
  if (index < 0) return undefined;
  const key = SLICE_KEYS[index];
  if (key) return key.toUpperCase();
  const shifted = SLICE_KEYS[index - SLICE_KEYS.length];
  return shifted ? `Shift+${shifted.toUpperCase()}` : undefined;
}

export type DeleteKeyAction = 'removeSlice' | 'deleteAudio' | 'none';

/**
 * What Delete / Backspace does in the sample editor.
 * Invariant: while the slice view is open the key never edits audio; it removes the selected
 * slice or does nothing. Only with the slice view closed does it delete the audio selection.
 */
export function deleteKeyAction(state: {
  sliceViewOpen: boolean;
  selectedSliceExists: boolean;
  hasAudioSelection: boolean;
}): DeleteKeyAction {
  if (state.sliceViewOpen) return state.selectedSliceExists ? 'removeSlice' : 'none';
  return state.hasAudioSelection ? 'deleteAudio' : 'none';
}
