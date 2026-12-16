=============================================================================
MONOTONE (.mon) in DEViLBOX
=============================================================================

How DEViLBOX handles the format:

- Load: open a .mon file; DEViLBOX's MONOTONE parser tells it apart from
  Maniacs of Noise .mon modules by header.
- Play: DEViLBOX's MONOTONE WASM engine.
- Grid: the song's tracks; notes and one effect per cell.
- Edit: notes and effects in the grid. A new-song template exists.
- Save/Export: the native export writes the module with the grid's edits.
- Limits: the original DOS tracker and its output devices are not
  available.

MONOTONE (adapted for DEViLBOX)

A multi-voice tracker for the PC speaker and other very simple sound devices. A song is patterns of rows and tracks, strung together by an order list. DEViLBOX loads .mon songs with a native parser and its own WASM player; the original DOS tracker itself is not available. See MONOTONE.TXT for the note range and effects.
