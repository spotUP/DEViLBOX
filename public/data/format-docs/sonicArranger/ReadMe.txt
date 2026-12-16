=============================================================================
Sonic Arranger (.sa, .sonic, sa.* and sonic.* prefixes) in DEViLBOX
=============================================================================

How DEViLBOX handles the format:

- Load: open a .sa or .sonic file, or a sa.* / sonic.* file. DEViLBOX's
  Sonic Arranger parser reads both the "SOARV1.0" editor save and the
  player-binary form (4EFA). A packed "@OARV1.0" file is not read by the
  parser and goes to UADE.
- Play: a SOARV1.0 file plays on DEViLBOX's Sonic Arranger WASM replayer.
  The player-binary form plays on UADE.
- Grid: four voices. Each song position names a start row in the shared
  track rows plus a note and sound transpose per voice; the Info line
  shows those values for the current position.
- Edit: notes, instruments, effects and volumes can be changed in the grid.
  Whether edits are heard live on the UADE route is unverified.
- Save/Export: the Export dialog's native export writes a .sa: the loaded
  module with the grid edits written into its track rows; unedited it is
  byte-identical. A new Sonic Arranger song starts from a built-in
  template (where the menu entry sits: unverified).
- Limits: an edited note that has no place in the module, or a value the
  track row cannot store, is not written and comes back as a warning.
  Whether instrument, synth wave, ADSR and AMF table edits are saved is
  unverified.

The text below is the original text from the Sonic Arranger song disk,
kept as it was written; it is about the songs, not DEViLBOX.


All  songs  in  this  drawer  are copyrighted by BrainTrace Design or other
persons.   No  song  may  be  used, spreaded or changed without the written
permission of the author(s).

Alle Lieder in diesem Verzeichniss sind Urheberrechtlich geschützt.  Keines
darf ohne Erlaubniss des Autors benutzt, verbreitet oder verämdert werden.

Kurzformen / Author's ID :

   BM__*          Branko Mikiç         / BrainTrace Design
   HB__*          Hans Bergstedt       / Softpoint Inter'l
   MSP_*          Mark O. Spengler     / Mark Oliver Spengler
   HYD_*          Hydelide             / Flashing Bytes U.K.
   ROB_*          Rob Hubbard          / Electronic Art


