=============================================================================
TFMX (mdat.*, .mdat, .tfmx, .tfx) in DEViLBOX
=============================================================================

The text below belongs to a separate Amiga TFMX editor (a modified TFMX 1.6
with 7 voice and Pro extensions) and its command line. That editor is not part
of DEViLBOX. How DEViLBOX handles TFMX Professional:

- Load: open or drop a file named mdat.*, tfmx.*, tfx.* or with the extension
  .mdat / .tfmx / .tfx. The import preference "tfmx" chooses between the
  native TFMXParser and UADE; UADE is the fallback. The sample file (.smpl)
  next to the module: how it is found is unverified.
- Play: with the native parser the module plays from the TFMX engine in
  DEViLBOX. The grid-provenance table marks tfmx as reproducing the module
  ("pass"); live engine swap keeps the position to about 30 ms.
- Edit: the pattern grid is built from the TFMX pattern commands and the
  trackstep table (step column). Instruments are TFMX macros played by the
  TFMX synth (TFMXSynth, TFMXModuleSynth). Wavetables, filter and macro-script
  editors are not offered for this format (format UI flags).
- Save: Export writes a new TFMX Professional file (TFMXExporter: header, text
  area, song table, pattern, macro and trackstep tables). A new TFMX song can
  start from the built-in template "tfmx.rocknroll".
- Not in DEViLBOX: the editor's command line options, icon tooltypes and
  NTSC fixes described below.
- Unverified: 7-voice (TFMX 7V) files in this importer (they use their own key,
  see tfmx7v), exact fidelity of exported macros and trackstep after edits.


This is a highly-modified TFMX-1.6 editor, with 7 voice and Pro format extensions (as well as NTSC bug fixes)
Fixed by marx marvellous.. what a cool guy ;)

set icon tooltypes or run from commandline with -h to see cli options.

it might crash on 040 systems. it normally works fine on my a1200/030
but still sometimes has crashes

i made a tiny change to the sourcecode to ignore the filesystem
on a drive. if you have problems with it use my modified version

if anyone wants to modify the code even more to make it 100% friendly then feel free.
the iff gui files can be modified also to make custom interfaces also :)

so... lets see some of you people make some cool 7channel tfmx mods..

marx did :)

/buzz
