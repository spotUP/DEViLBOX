Organya (.org) in DEViLBOX

Organya is the music format of Cave Story (Doukutsu Monogatari). The format and its original editor, Organya Twei, were made by Studio Pixel (Daisuke Amaya) from 1999. Organya Twei is the later version maintained by Rxo Inverse (Twei), who inherited the library in 2003 for the game STARGAZER and published the source under a BSD licence.

In DEViLBOX

- Load a .org file like any other song. DEViLBOX detects the format from the "Org-" magic bytes, plays it with the Organya engine, and shows the tracks in the pattern grid.
- 16 tracks: 8 melody tracks and 8 drum tracks. Each track plays one sound at a time.
- Melody tracks choose one of 100 waveforms. Drum tracks choose one of 42 sounds. The sound is a property of the track, not of the single note.
- The per-track fine frequency offset (used for the chorus effect), the "pipi" flag, the loop points and the tempo wait value are kept in the file and played, but they are not shown in the grid.
- Each event shows its note, volume (volume column), length (effect 14, in ticks) and pan (second effect 8, 0 keeps the previous pan). A note typed on an empty cell inserts a new event; events cannot be removed or moved.
- Export writes the loaded file back to .org with your grid edits applied; an unedited song exports byte for byte identical.

Not part of DEViLBOX

- The original Windows editor (Org211.exe), its DirectX and Visual C++ 6.0 requirements, and the Visual Studio 6.0 development notes.
- The export to a standard MIDI file of the original editor.

See help.txt in this folder for the original editor's behaviour, and Orgena.txt for the file layout notes.

Credits: Studio Pixel (original library), Twei / Rxo Inverse (Organya Twei). Licence: BSD.
