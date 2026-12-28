/**
 * The GT Ultra key map as data: feeds the "?" help sheet (gtKeyGroups) and tooltip text.
 *
 * GT_KEY_GROUPS are the keys of GTKeyboardHandler.ts (if-chain; when a binding changes there, change it here too).
 * With the original GoatTracker keys in force (scheme 'goattracker'), originalFormatKeys.ts claims some keys first;
 * those come from public/keyboard-schemes/goattracker.json, and handler bindings marked `original` are hidden.
 * gtKeyTable.test.ts pins both against originalFormatKeys.ts.
 */
import goattrackerScheme from '../../../public/keyboard-schemes/goattracker.json';

/** `original`: the original GoatTracker keys claim this binding, so it acts only on the global scheme. */
export interface GTKeyBinding { keys: string; action: string; original?: true }
export interface GTKeyGroup { title: string; bindings: GTKeyBinding[] }

export const GT_KEY_GROUPS: GTKeyGroup[] = [
  { title: 'Playback', bindings: [
    { keys: 'Space', action: 'Play or stop', original: true },
    { keys: 'F1', action: 'Play from the start', original: true },
    { keys: 'F2', action: 'Play from the cursor', original: true },
    { keys: 'F3', action: 'Stop' },
  ] },
  { title: 'Editing mode', bindings: [
    { keys: 'Escape', action: 'Toggle Record: on writes into the pattern, off only jams notes' },
    { keys: 'Z to M, Q to P', action: 'Play and enter notes (note column)' },
    { keys: '0 to 9, A to F', action: 'Enter hex digits (instrument, command, data columns)' },
    { keys: 'F9 / F10', action: 'Octave down / up' },
    { keys: 'Shift+Z', action: 'Cycle auto-advance after entry: note, all, off' },
    { keys: 'F5 / F6 / F7 / F8', action: 'Edit step 0 / 1 / 2 / 4 rows' },
    { keys: '+ / -', action: 'Next / previous instrument' },
  ] },
  { title: 'Moving', bindings: [
    { keys: 'Arrow keys', action: 'Move the cursor' },
    { keys: 'Page Up / Page Down', action: 'Move 16 rows' },
    { keys: 'Home / End', action: 'First / last row' },
    { keys: 'Tab / Shift+Tab', action: 'Next / previous channel' },
    { keys: 'Ctrl+Shift+U', action: 'Show one channel with its automation lanes' },
  ] },
  { title: 'Pattern', bindings: [
    { keys: 'Delete', action: 'Clear the cell', original: true },
    { keys: 'Insert', action: 'Insert a row', original: true },
    { keys: 'Backspace', action: 'Delete a row' },
    { keys: 'Shift+Arrows', action: 'Extend the block selection' },
    { keys: 'Ctrl+C / Ctrl+V / Ctrl+X', action: 'Copy / paste / cut the block', original: true },
    { keys: 'Ctrl+Z / Ctrl+Y', action: 'Undo / redo' },
    { keys: 'Ctrl+I', action: 'Interpolate the selection' },
    { keys: 'Ctrl+Shift+Up / Down', action: 'Transpose up / down' },
    { keys: 'Shift+O / Shift+P', action: 'Shrink / expand the pattern length' },
  ] },
  { title: 'Instruments and orders', bindings: [
    { keys: 'Shift+C / Shift+V / Shift+S', action: 'Copy / paste / swap instrument', original: true },
    { keys: 'Shift+F5 / Shift+F6', action: 'Copy / paste order list entry' },
  ] },
  { title: 'Help', bindings: [
    { keys: '?', action: 'Show this sheet' },
  ] },
];

/** The original GoatTracker 2 keys, as the shortcut sheet lists them: "play_song_start" -> "Play song start". */
export const GT_ORIGINAL_BINDINGS: GTKeyBinding[] = Object.entries(goattrackerScheme.platform.pc)
  // The scheme file also holds this key of DEViLBOX itself; GT_KEY_GROUPS lists it.
  .filter(([, cmd]) => cmd !== 'focus_channel_lanes')
  .map(([keys, cmd]) => ({ keys, action: cmd.charAt(0).toUpperCase() + cmd.slice(1).replace(/_/g, ' ') }));

/** The "?" sheet for the effective key scheme (useEffectiveKeyScheme). */
export function gtKeyGroups(scheme: string): GTKeyGroup[] {
  if (scheme !== 'goattracker') return GT_KEY_GROUPS;
  const rest = GT_KEY_GROUPS
    .map((g) => ({ ...g, bindings: g.bindings.filter((b) => !b.original) }))
    .filter((g) => g.bindings.length > 0);
  return [{ title: 'GoatTracker 2 keys', bindings: GT_ORIGINAL_BINDINGS }, ...rest];
}

/** Tooltip text: "Label (Key)". */
export function withKey(label: string, keys: string): string {
  return `${label} (${keys})`;
}
