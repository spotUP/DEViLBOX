# Pattern (adapted for DEViLBOX)

The original page describes the pattern view of the Furnace program. DEViLBOX edits Furnace songs in its own tracker pattern editor (src/components/tracker), not in the Furnace window. The pattern concepts carry over; the Furnace-specific menus and keys do not.

## Pattern layout (concept, applies)

A pattern is a grid of channels (columns) and numbered rows. Each channel has these subcolumns in this order: note, instrument, volume, then one or more effect columns, each split into an effect type and an effect value. All values except the note are hexadecimal. An effect with no value is treated as 00. Most Furnace effects run until cancelled by the same effect with value 00. The effect list is on the Effects page.

In DEViLBOX the channel context menu (src/components/tracker/useChannelMenuItems.tsx) has Note Columns (1 to 4) and Effect Columns (1 to 8) submenus; the available counts depend on the format or chip, and the Furnace-specific limits are unconfirmed.

## Cursor, selection and channels (confirmed in code)

- Channel menu: Mute and Solo entries (same file). Whether a plain click on the channel name mutes it, and whether double-click soloes it as in Furnace, is unconfirmed.
- Cell context menu (src/components/tracker/CellContextMenu.tsx) offers Transpose Block (+1 and -1 semitone, +1 and -1 octave) and interpolate and humanize operations. The full Furnace right-click menu is not reproduced.
- Edit Step (Step) and Octave (Oct) are set in the pattern bottom bar (PatternBottomBar.tsx).
- Transpose selection with Ctrl-Up and Ctrl-Down (semitone) and Ctrl-Shift-Up and Ctrl-Shift-Down (octave); only while record mode is on (src/hooks/tracker/useTrackerInput.ts).
- Space toggles recording mode (see the Keyboard page).

## Not available or unconfirmed

- The "++" corner menu (effect column collapse, pattern names per channel, channel group hints, visualizer, channel status icons): not found. Note and pitch status icons per channel: not confirmed. DEViLBOX has its own channel VU meters (ChannelVUMeters.tsx).
- The Channels window for renaming and hiding channels, and the Speed window for row highlights: not available as in Furnace. Per-channel color is available in the channel menu.
- Raw note mode (entering raw frequency or period values): not found. Unconfirmed.
- Furnace key list (PageUp 16 rows, Home, End, Alt-arrow selection moves, Ctrl-F1 to F4 transpose, Ctrl-A, Ctrl-Y redo): unconfirmed. Confirmed in DEViLBOX: Ctrl-Z undo, Ctrl-Shift-Z redo.
- Rebinding keys in a Settings Keyboard tab as in Furnace: unconfirmed.

## Special notes (concept, applies to Furnace songs)

- OFF: note off. Key off for FM or hardware envelope channels, note cut otherwise.
- === (note release): triggers macro release; on FM channels it also triggers key off.
- REL (macro release): like note release but no key off on FM channels.
Whether the DEViLBOX note entry offers all three is unconfirmed.
