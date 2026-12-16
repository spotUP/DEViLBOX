=============================================================================
MED / OctaMED (.med, .mmd0, .mmd1, .mmd2, .mmd3) in DEViLBOX
=============================================================================

How DEViLBOX handles the format:

- Load: open the module with the normal file load. Files ending in .med,
  .mmd0 to .mmd3, Amiga prefix names (med.name, mmd0.name ...) and any file
  starting with the MMD0 to MMD3 magic are read by DEViLBOX's own MED
  parser. MMD0 songs are tagged med_mmd0, MMD1 and later med_mmd1.
- Play: UADE's OctaMED player plays MMD0, MMD1 and MMD2 songs of up to 4
  channels. MMD3 songs and songs with more than 4 channels are played by
  libopenmpt, so every track gets its own channel, scope and meter.
  OctaMED synth instruments become OctaMEDSynth instruments.
- Grid: one column per track with note, instrument and one command column
  (command and data byte). There is no separate volume column.
- Edit: cells can be edited in the grid. On songs that libopenmpt plays the
  grid is still editable and saved, but edits are not heard live (libopenmpt
  has no live cell write).
- Save: the Export dialog's "Native Format (with edits)" writes the module
  it was loaded from with each edited cell written in place, so an unedited
  song saves unchanged. The file gets the .mmd0 extension even when it holds
  an MMD1 or later module. A song that did not come from a MED file is
  written as a new 4-channel MMD0.
- Limits: the original MED program (its panels, requesters, keyboard
  shortcuts, player libraries) is not part of DEViLBOX. Editing OctaMED
  synth instrument waveforms and programs is unverified.

The text below is from the original MED distribution, kept as it was
written; it describes the Amiga program, not DEViLBOX.

MED V2.13 - Read Me (adapted for DEViLBOX)
MED - music editor V2.13, (C) 1989, 1990 Teijo Kinnunen, released 24.9.1990.

MED is a music editor for the Amiga. It was designed for making music for programs (demos, games) but also works as a stand-alone music program. It started as a SoundTracker clone and added many features SoundTracker and NoiseTracker lacked, including MIDI support.

In DEViLBOX you open MED songs with the normal file loader; the song appears in the pattern grid and plays with the normal transport. The original program, its drawer layout (MED2.13, DEMOS, MEDPLAYER, DOCS, PROGRAMMERS), the demo songs, the two player programs and the Assembler, Basic and C examples are not part of DEViLBOX. Format and command facts from the original documents are kept in the MED.doc file for this format.

Original licence, kept for the record
-------------------------------------
MED V2.13 is copyright 1989, 1990 Teijo Kinnunen and is not in the public domain. The files may not be modified, MED may not be sold as a commercial program, and this Read Me must always be included with MED. Including MED in commercial packages needs the author's written permission; this does not apply to the "modplayer" play-routine, "medplayer.library" or MEDPlayer. MED is provided "as is".

Credits from the original: graphics by DeluxePaint II and III (Dan Silva, Electronic Arts); ILBMDump (Electronic Arts); the 8SVX loader by Steve Hayes of Electronic Arts, the only part of MED not written by the author; compiled with Lattice C V5.04 and assembled with A68k V2.42 (Brian R. Anderson, Amiga conversion by Charlie Gibbs).
