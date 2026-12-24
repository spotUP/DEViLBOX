# Grid cells hold the typed note, never the heard note

Owner rule (2026-12-01): every format's pattern grid shows exactly what its native tracker or editor shows. For a
note cell that is the note the composer typed. Any pitch change the player adds at play time stays out of the cell.

This document exists because one mistake repeated across many parsers. Read it before writing or changing any
importer, exporter or pattern layout.

## The mistake

Many formats store a track (or block, or pattern line) once and play it at several song positions, each with a
transpose. Others add a song-wide or per-instrument transpose. Importers used to bake those terms into the cell:

```ts
// WRONG: the grid shows the heard pitch, not the typed note
cell.note = storedNote + position.transpose + instrument.transpose;
```

Formats found with this bug on 2026-12-01 (all fixed to the typed note):

| Format | Baked term | Native editor shows |
|--------|-----------|--------------------|
| OctaMED / MMDC (`MEDParser.ts`) | song playtransp, instrument strans, octave fold | typed note |
| HivelyTracker / AHX (`HivelyParser.ts`) | position-list track transpose | typed note |
| Future Composer (`FCParser.ts`) | sequence transpose | typed note |
| SidMon 1 / 2 | track transpose | typed note |
| SoundMon (`SoundMonParser.ts`) | step-table transpose | typed note (+ sound transpose in instrument column) |
| Sonic Arranger (`SonicArrangerParser.ts`) | position note transpose | typed note |
| InStereo 1.0 / 2.0 | position noteTranspose (IS2: unless the line sets disableNoteTranspose) | typed note |
| Synthesis, Digital Mugician | position transpose | typed note |
| Delta Music 1 | track transpose (in period-index steps) | typed note; a synth instrument's notes carry the pitch its looped wave sounds (`dm1WaveShift`), a sample's the period's name |
| Delta Music 2 | track transpose | typed note; a synth instrument's notes carry the pitch its looped wave sounds (`dm2WaveShift`), a sample's the period's name |
| Sawteeth | part transpose | typed note |
| PreTracker | position transpose | typed note |
| PumaTracker | position noteTranspose | typed note; an instrument that starts on a built-in 32-byte wave carries the pitch it sounds at (`pumaWaveShift`), a sample's the period's name |
| Fred Gray (`FredGrayParser.ts`, 2026-12-24) | EXCEPTION: track offset, note mask and song transpose are in the name | the pitch the byte sounds: the player's period, raised for the 16-byte wave the voice loops (`audibleShift.ts`); `storeNote` / `playedNote` map it back to the byte |
| Maniacs of Noise (`maniacsOfNoiseGrid.ts`, 2026-12-24) | track transpose | typed note; each instrument's looped wave (16, 32 or 64 bytes) raises its name (`maniacsOfNoiseWaveShift`), samples keep the period's name |
| SynTracker (`SynTrackerParser.ts`, 2026-12-24) | position transpose per voice | typed note; the 32-byte synth instruments 1-16 are named by the pitch they sound at (`synTrackerWaveShift`), samples by the period |
| MMDC (`MMDCParser.ts`, 2026-12-24) | song transpose + the instrument's transpose + the octave fold (`medSoundedNote.ts`) | typed note; the sum is `playTranspose`, for the instrument in force on the voice |
| EMS v6 (`EMSv6Parser.ts`, fixed 2026-12-07) | track-list transpose 0xFDnn, instrument shift 0xFCnn (`playInstrumentTranspose`) | typed note, typed instrument |
| The Musical Enlightenment (`TMEParser.ts`, fixed 2026-12-07) | position note transpose, track instrument transpose (`playInstrumentTranspose`); neither on a step flagged absolute | typed note, typed instrument |
| Tronic (`TronicParser.ts`, fixed 2026-12-07) | sequence step transpose (period-table index steps) | typed note |
| Ron Klaren (`RonKlarenParser.ts`, fixed 2026-12-19) | position-list entry transpose (period-table index steps) | typed note; a looped wave is named by the pitch it sounds at (`audibleShift.ts`); EXCEPTION for recorded samples, see below |
| Kris Hatlelid (`KrisHatlelidGrid.ts`, fixed 2026-12-22) | track-list entry transposition | typed note, named by the period its instrument plays it at (the sample's VHDR cycle length sets the octave per instrument) |
| PMD (`PMDGrid.ts`, fixed 2026-12-22) | part shift commands F5, E7 and B2 | typed note: FM key byte 0x40 and SSG key byte 0x30 = C-4, checked against the driver's own frequency words |
| SunTronic (`SunTronicParser.ts`, fixed 2026-12-23) | per-voice step transpose of the sequence table | typed note: table index `~byte`; the player sounds index `~byte - transpose` (a lower index is a higher note) |
| MCMD (`MCMDParser.ts`, fixed 2026-12-23) | track row note transpose, track row instrument transpose (`playInstrumentTranspose`) | typed note, typed instrument; its 16- and 32-byte waves are named by the pitch they sound at (`audibleShift.ts`) |
| Jeroen Tel (`JeroenTelParser.ts`, fixed 2026-12-23) | track-list transpose | stored note byte + 13 (byte 0 = C-1); the transpose is `playTranspose` |
| Thomas Hermann (`thomasHermannGrid.ts`, 2026-12-23) | per-voice transposition of the position | typed note; the position transposition is `playTranspose` |
| Jesper Olsen (`jesperOlsenGrid.ts`, `jesperOlsenOldGrid.ts`, 2026-12-23) | voice transpose; the older song form also adds a song transpose and the sample's note offset | typed note; the sum is `playTranspose` |
| Quartet ST (`quartetStGrid.ts`, 2026-12-23) | none in the format | typed note, stored as the editor's 32-bit frequency value; the instrument is the sample select record in force |
| Major Tom (`MajorTomParser.ts`, fixed 2026-12-23) | transpose byte per position, added to the note byte | typed note; `playTranspose`, one grid pattern per distinct transpose |
| Jason Page (`jasonPageGrid.ts`, fixed 2026-12-23) | track word transpose | typed note; the Graftgold and Virocop replayers have different period tables, so the same byte names a different note in each |
| Visual Composer (`rolGrid.ts`, 2026-12-23) | none: the format has no transposition | stored number = MIDI note, 0 = rest (shown as note off); a number above the grid stays as the N effect |
| Reality AdLib Tracker 1 and 2 (`radFormat.ts`, 2026-12-23) | none in patterns; an instrument riff or a T effect takes the note as the riff's transposition | stored octave and note, octave * 12 + 1-12, 15 = note off; "last instrument again" shows the instrument the player starts, blank when it differs between plays; riffs are not in the grid |
| Sound Images, Tony Williams (`tonyWilliamsGrid.ts`, fixed 2026-12-23) | transpose commands per voice (87) or for all voices | typed note = note byte + 13 (period 856, the first entry of the module's own table); `playTranspose` |
| Sound Factory (`SoundFactoryParser.ts`, fixed 2026-12-19) | voice transpose opcode | typed note; a looped wave is named by the pitch it sounds at (`audibleShift.ts`) |
| GlueMon (`GlueMonParser.ts`, fixed 2026-12-23) | none | typed note; its 32-byte waves are named by the pitch they sound at (`audibleShift.ts`) |
| Voodoo Supreme, Voodoo (`voodooSupremeGrid.ts`, fixed 2026-12-23) | none reported; the 0x8a transpose is in the name | played note; a synth voice (32-byte wave) is named by the pitch it sounds at, a sample voice (0x88 mode bit 0x20) by its period |
| CustomMade (`CustomMadeParser.ts`, 2026-12-17) | none: EXCEPTION, the voice-list entry transpose is baked into the cell (owner decision 2026-12-17: compiled driver with no editor, so the grid shows the heard note; layout `storeNote` / `playedNote` map it back to the track byte) | heard note = byte + 1 + transpose - $18 |

Known gaps (2026-12-02): PreTracker shares one grid pattern between positions with equal tracks and transposes; a track
played under different transposes still shows in several patterns (save writes the track bytes, last edit wins).
PumaTracker shares one grid pattern between order entries with equal bytes (same tracks, transposes and speed, the
digmug.c dm_grid rule); entries that play the same tracks under different transposes still get their own pattern,
because `playTranspose(pattern, row, channel)` cannot tell positions apart. The PumaTracker order instrument transpose
is play-time too: the cell holds the typed instrument and the layout reports the transpose via `playInstrumentTranspose`.
InStereo! 1.0 does the same with the position sound transpose (`UADEPatternLayout.playInstrumentTranspose`).
InStereo! 2.0 still shows instrument + sound transpose (remapped to the flat instrument list); instrument is a
`positionBoundFields` field there, so an instrument edit keeps the stored byte.

MusicLine Editor (2026-12-07): a part is one single-channel grid pattern, played from per-channel track tables under
several transposes (13 of 29 parts in `harmonic disorder.ml`), so `playTranspose(pattern, row, channel)` cannot report
it. The transpose travels with the track-table entry instead: `TrackerSong.channelTrackTransposes[channel][position]`
(semitones). Code that needs the heard pitch adds that entry; the track table editor does not show it yet.

Symptoms of the mistake:
- The grid shows a different note from the native editor for the same file.
- One stored track needs several grid patterns (one per transpose), so an edit in one position does not reach the
  others. Patterns must stay shared, as they are in the native editor.
- Save writes the heard note back, so every transposed position drifts by its transpose on each round trip.

## The rule

1. **Cell note = typed note.** Only a constant note-base mapping is allowed, the one that makes the cell read like
   the native tracker (octave base per format: skill `format-pitch-octave`, `periodNotes.ts` 428 = C-2). That
   mapping is per format, never per position or instrument.
2. **Play-time transpose goes in the layout.** Report it through `playTranspose(pattern, row, channel)` on the
   format's pattern layout (`src/engine/uade/UADEPatternEncoder.ts`). It returns the transpose in the format's own
   note steps, 0 where the player adds none (for example an IS2 line with disableNoteTranspose). The grid never
   applies it. Use the older `noteOffset` hook only for a format whose native editor really shows the transposed
   note; say which editor and why in a comment.
3. **Cell `period` keeps the sounded pitch.** Code that needs the heard frequency (keyboard preview, pitch tests,
   visualisers) reads `period`, or adds `playTranspose` to the typed note. MED does this in one helper:
   `medSoundedNote.ts`. Reuse that pattern; do not recompute transpose in a component.
4. **Save writes the typed note unchanged.** The exporter writes the cell note (minus the constant base) and leaves
   every transpose table as loaded. A load-save round trip must be byte-exact for unedited cells.
5. **Instrument-level transpose is shown where the native editor shows it.** SoundMon shows sample + sound
   transpose in the instrument column; it does not change the note.

## Checklist for a new or changed format

- [ ] Name the native editor (tracker or editor the composer typed into). No editor (compiled composer driver):
      the rule does not apply; say so in the parser header.
- [ ] Grep the parser: `transpose|transp|strans|noteOffset|semitone|fold|\+ *trans`. No term may be added to
      `cell.note`.
- [ ] Every play-time transpose is in `playTranspose`.
- [ ] Tracks shared by several positions map to one grid pattern.
- [ ] Exporter writes the typed note; transpose tables pass through.
- [ ] Tests (copy an existing one):
  - grid shows the typed note: `src/lib/import/formats/__tests__/hivelyGridShowsTypedNote.test.ts`
  - round trip keeps the typed note: `src/lib/import/__tests__/medTypedNoteRoundTrip.test.ts`
  - preview pitch = song pitch adds `playTranspose`: the per-format blocks in
    `src/engine/__tests__/keyboardPreviewReplayers.test.ts`

## Exception: AHX and HVL carry HivelyTracker's names

Owner decision 2026-12-19, for these two formats only. Every other Amiga format names a note after the period the
replayer writes (`periodToNote`). AHX and HVL grids show the names HivelyTracker prints (`notenames[]` in its
`gui.c`): note byte 1 is C-1, byte 25 is C-3, byte 60 is B-5.

- The native step (`hivelyNative`), the files and the engine keep the raw byte. Only the grid cell is 12 higher.
- The shift lives in one place: `hivelyNoteToCell` / `hivelyNoteFromCell` in `src/lib/amiga/periodNotes.ts`. Never add
  or subtract 12 by hand.
- Byte 0 and cell 0 are empty. A grid note outside C-1 to B-5 has no byte and is refused, not clamped or cleared.

## Exception: Ron Klaren recorded samples show the heard note

Owner decision 2026-12-19. In `rk.journey` channel 4 the recorded samples store C-0 (period 1712) under a position
transpose of +24, and play at period 428. Their cells show C-2, the period the sample plays at.

- Which instruments: the type byte of the instrument record, the one the replayer branches on
  (`RonKlarenConfig.isSample`). Looped waves keep the typed note and the `audibleShift.ts` name.
- The cell's name is stored index + the transpose of the position that row plays. Nothing is a fixed offset: a track
  played under two transposes shows two names, each the note heard there, and both cells write the same stored byte.
- `playTranspose` is 0 on these cells, so playback and keyboard audition do not add the transpose a second time.
  `entryTranspose` always gives the transpose the replayer adds to the stored byte.
- Writing a note subtracts the same transpose. A note that has no byte, or that the period table does not reach under
  that transpose, is refused with a reason and never stored as another note.

## Not this rule

A format whose native editor itself displays the transposed note keeps that display. Confirm it from the editor
(source, manual or screenshot), write the source in a comment, and use `noteOffset` for the edit path.
