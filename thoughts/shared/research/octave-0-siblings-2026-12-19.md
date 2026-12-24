# Notes below C-1 in ten formats: real or misnamed (2026-12-19, 0b7c13)

Ledger: OCTAVE-0-SIBLINGS-MEASURE (measurement for OCTAVE-0-SIBLINGS). Read-only, no source change.

## Rule and method

- Naming rule (`src/lib/amiga/periodNotes.ts`): period 1712 = C-0, 856 = C-1, 428 = C-2. Below C-0 the name is written `G-(-1)`.
- Heard pitch = 3546895 / (period x loop bytes), named with A-4 = 440 Hz. It assumes the loop holds one cycle of the wave.
- A 32-byte loop at period 1712 sounds at 64.7 Hz = C-2. The heard name is therefore two octaves above the period name. "Short-wave naming" below means this: the name follows the period, as the rule says, and the ear hears a higher note.
- Seven formats: the grid was compared with the Paula period and length writes of the real replayer in UADE, per row. "Hit" = the period of the shown note is written in that row.
- AHX: arithmetic from the replayer source, not captured from a render. Desire: the module's own period table and the player formula only, because neither UADE nor the nuade headless run gave sounding voices for this file.

## Verdicts

| Format, song | Example (voice, row, instrument: shown, period, heard) | Transpose | Verdict | Cause | Proposed fix |
|---|---|---|---|---|---|
| GlueMon, gnu-song | v0 r848: G-0, 2280, 48.6 Hz G-1 | none in player | **Wrong name**: grid is 12 semitones above the period name in 1188 of 1190 notes | `src/lib/import/formats/GlueMonParser.ts:155` (`idx + 1`; table idx 24 = period 856 = C-1) | Name from the period (`idx - 11`) in the parser, and the inverse in `src/engine/uade/encoders/GlueMonEncoder.ts:37,41` and its fresh-note path |
| AHX, aces_high | ins 6: G-0, 2280, 97.2 Hz G-2 (16-byte wave) | position -5..+5, correctly not in the cell | **Wrong name against the editor**: HivelyTracker prints note 1 as C-1, our grid prints C-0 | `src/lib/import/formats/HivelyParser.ts`, `hivelyStepToCell`; editor names: `third-party/hivelytracker-master/gui.c:191` | Show AHX/HVL one octave higher, with every native-note consumer and `HIVELY_TYPING_OCTAVE` (`periodNotes.ts:168`) |
| AProSys, action | v0 r0 ins 1: A-0, 1018, 217.8 Hz A-3 (16-byte loop) | not separated | Short-wave naming; 116/116 low rows hit | none | none |
| CustomMade, battle squadron hiscore | v0 r0 ins 15: F-0, 1280, 86.6 Hz F-2 | baked in, owner decision 2026-12-17 | Short-wave naming; 56/56 hit | none | none |
| Desire, batmanreturns | v0 r12 ins 9: B-0, 912, heard not measured | stream + instrument transpose are in the name | Name agrees with the static table; **heard pitch not derived** | none found; the comment at `src/lib/import/formats/DesireParser.ts:328` is wrong (sum 48 = period 456 = B-1, not 512 = A-1) | Correct the comment |
| Major Tom, pseudofever | v1 r12 ins 5: G-0, 1128, 98.3 Hz G-2 | all 0 in this song | Short-wave naming; 180/274 low rows hit, see limits | none for this song | Latent: position transpose is not reported; put it in `playTranspose` |
| PumaTracker, liquid kids lv1a | v0 r8 ins 4: F#0, 1208, 91.8 Hz F#2 | appears to be 0 in the sampled rows | Short-wave naming; most low rows exact | none | none |
| Synthesis, space sound | v0 r0 ins 1: D-0, 1524..1534 vibrato, 18.2 Hz D-0 (128-byte loop) | none seen | **Real low note**; 4/4 hit | none for this song | Latent: `Math.max(1, ...)` in `SynthesisParser.ts:479,584` would turn notes below C-0 into C-0; remove the clamp |
| Voodoo, voo8 | v3 r168 ins 2: E-(-1), 2688, 41.2 Hz E-1 | 0x8a transpose is in the name | Short-wave naming; 506 of about 580 low rows exact | none | none |
| Voodoo Supreme, silkworm | v1 r48 ins 3: D-0, 1512, 73.3 Hz D-2 | 0x8a transpose is in the name | Short-wave naming; 639 low rows exact | none | none |

## Fixed 2026-12-23 (shortwaves)

- **Voodoo, Voodoo Supreme** (one parser, `voodooSupremeGrid.ts`): every voo8 voice loops AUDxLEN 0x10 = 32 bytes, so names go up 24. In silkworm, voices with LEN 64 words stream recorded samples and keep the period's name; the mode byte of command 0x88 (bit 0x20) tells them apart.
- **MCMD** (`MCMDParser.ts`): 32-byte waves were named 2 octaves too low, 16-byte waves 3. Recorded samples keep the period's name, also those with a short loop at their end. A drum whose frequency sequence has the top bit set plays one fixed period whatever the cell holds; the key now plays that period.

## Fixed 2026-12-23 (shortwaves2)

- **CustomMade** (`CustomMadeParser.ts`): the name follows the instrument's wave. A looped, non-flat wave of 32 bytes goes up 24 semitones, 16 bytes 36, 8 bytes 48. One-shot samples and flat waves keep the period's name.
- **AProSys** (`AProSysParser.ts`, `AProSysSynth.ts`): generated waves (record kind 3) go up by their length: 4 words 48, 8 words 36, 16 words 24, 32 words 12, 64 words 0. A whole looped sample (kind 0) follows the same rule. Kind 5 (only ppy and santymohl, instrument 12) keeps the period's name.
- In both formats the key, a typed note, a shared cell and a saved song follow the name.
- **MCMD conversion** (`OpenMPTExporter.ts`): MOD, XM, S3M and IT export now reads `relativeNote` and `fixedPeriod`. Error in cents before: MCMD to XM and S3M waves +3600, drum instrument 6 +1200, drum instrument 4 -6100; to MOD waves +2300, instrument 4 -7400, instrument 6 -1300; a plain MOD to XM, IT and S3M about +1215, to MOD about -103. After: at most 6 cents. `src/lib/export/modExport.ts` (`exportSongToMOD`) does not read the two fields and was not changed or measured.

## Measured 2026-12-23, not changed (shortwaves2)

Numbers are pitches as the period names them (1 = C-0, 25 = C-2), low..median..high. A 32-byte wave sounds 24 higher, 16 bytes 36, 64 bytes 12.

- **PumaTracker**: liquid kids ins 4 (32 bytes) -9..6..23, ins 6 21..28..43, samples ins 7, 13, 14, 15 24..48. St-castle, all 32 bytes: ins 1-3 22..27..42, ins 5 27..39..46, ins 6-7 8..18..27, ins 8 39..44.
- **Delta Music 1**: crusaders1, 32 bytes: ins 1 36..47, ins 2 1..29..41, ins 3-4 6..14..29, ins 5 and 7 26; sample ins 6 at 38. Triplex1: 32-byte waves 1..21..35, samples 30..47. Needs a rule per instrument.
- **Fred Gray**: 16-byte waves. Blacklamp voice 1 11..30..44, voice 2 15..25..40, voice 3 -12..1..13. Eco -12..31, where ins 3 is a 376-byte loop at -12..2. Stargoose -12..47. Victoryroad -10..35. Eco shows that one shift for the format is wrong.
- **Maniacs of Noise**: gyroscope ins 2 (64 bytes) 8..13..16, ins 1 29..44, ins 3 (16 bytes) 29..46, ins 4-12 (32 bytes) 17..23. Mysterworlds ins 12 (16 bytes) 14..28. Unreal flying (32 and 64 bytes) 6..45. Unreal level 2 ins 1 (32 bytes) -12, ins 2 (32 bytes) 27..46, the rest recorded samples. Conspiracy and dragonwars have only recorded samples. Needs a rule per instrument.
- **SynTracker**: every wave is 32 bytes. Autumn 4..47 (bass -12..18), billich -10..45, glowing -12..44, grey -5..44, nuclear -5..44, relax -4..44. Curious thoughts goes below the lowest grid note, so its grid is not shown at all; the +24 names would let it show. Noname-tekkno has samples only.

## Fixed 2026-12-24 (commits a005233729, 701551702b)

Closes the list above and the PumaTracker section below. In all five, the grid, key, typed note, export and saved songs share one shift per instrument. Samples keep the period's name.

- **PumaTracker** (`pumaWaveShift`): built-in 32-byte waves go up 24. Liquid kids ins 4, position 0: B-0 now B-2; samples 7, 13, 14, 15 unchanged.
- **Delta Music 1** (`dm1WaveShift`): 32-byte waves go up 24. Samples (crusaders1 ins 6, triplex1 ins 2-4) unchanged.
- **Fred Gray** (`FredGrayParser.ts`): 16-byte waves go up 36. Blacklamp D#3 now D#6; eco ins 3 (376-byte loop) unchanged.
- **Maniacs of Noise** (`maniacsOfNoiseWaveShift`): 64 bytes 12, 32 bytes 24, 16 bytes 36, by the instrument's first wave. Conspiracy and dragonwars hold samples only, unchanged.
- **SynTracker** (`synTrackerWaveShift`): instruments 1-16 (32 bytes) go up 24, samples unchanged.
- Limits: a Maniacs of Noise edit that changes only the instrument keeps the note byte, so the name can move after a reload. PumaTracker instrument 0 keeps the plain period name.

## Superseded: PumaTracker before the fix (read 2026-12-23)

Volume script C0 number >= 10 selects a built-in 32-byte wave; samples 0..9 loop whole when shorter than 0x50 words, longer ones play once. The name depends on the cell's instrument plus the order's instrument transpose. `PumaTrackerEncoder.ts`, `pumaTrackerTrack.ts` and `PumaTrackerExporter.ts` have neither the position nor the sound at hand, so they need that input first. About 14 test files touch it.

## More examples

Form: shown name, period, heard. Loop is 32 bytes unless stated.

- **GlueMon**: v0 r864 A#0, 1920, 57.7 Hz A#1. v0 r880 F-0, 2560, 43.3 Hz F-1. v1 r0 C-0, 3424, 32.4 Hz C-1. After the fix these read A#(-1), F-(-1), C-(-1).
- **AHX**: ins 6 G-0 with transpose +5: 1712, 129.5 Hz C-3; with -5: 3048, 72.7 Hz D-2; with -2: 2560, 86.6 Hz F-2 (all 16 bytes). ins 10 A-0: 1016, 109.1 Hz A-2. ins 10 F-0: 1280, 86.6 Hz F-2. ins 16 A-0: the instrument list sets its own note, period 151. Replayer: `hvl_replay.c:1767-1783`.
- **AProSys**: v1 r66 D-0, 1524, 36.4 Hz D-1 (64 bytes). The song has only these two distinct low note/instrument pairs, so five different examples do not exist.
- **CustomMade**: ins 15 G#0, 1076, 103 Hz G#2 (r336). C#0, 1616, 68.6 Hz C#2 (r48). D#0, 1440, 77.0 Hz D#2 (r384). v2 r390 A#0, 960, 115.5 Hz A#2. v1 r0 ins 1 C-0, 1712, one-shot sample, no loop pitch.
- **Desire** (period calculated): v0 r142 ins 9 A-0, 1024. v3 r102 ins 2 G#0, 1085. v3 r108 G-0, 1149. v3 r114 F#0, 1218. v3 r120 E-0, 1367. v3 r132 D-0, 1534. 28 of 117 notes are low. The table is at file offset 0x776; formula from `dsr_driver.c:81,144,405`.
- **Major Tom**: ins 5 F-0, 1272, 87.1 Hz F-2 (r64). D-0, 1512, 73.3 Hz D-2 (r128). A-0, 1008, 110 Hz A-2 (r0). C-0, 1696, 65.4 Hz C-2 (r92). E-0, 1344, 82.5 Hz E-2 (r28).
- **PumaTracker**: ins 4 G#0, 1076, 103 Hz G#2 (r6). E-0, 1356, 81.7 Hz E-2 (r32). B-0, 906, 122.3 Hz B-2 (r0). B-(-1), 1812, 61.2 Hz B-1 (r132). E-(-1), 2712, 40.9 Hz E-1 (r352).
- **Voodoo**: v3 B-(-1), 1792, 61.9 Hz B-1 (r96). A-(-1), 2016, 55 Hz A-1 (r144). E-0, 1344, 82.5 Hz E-2 (r227). B-0, 896, 123.7 Hz B-2 (r200). ins 10 D-0, 1512, 73.3 Hz D-2 (r722).
- **Voodoo Supreme**: v1 C-0, 1696, 65.4 Hz C-2 (r56). G-(-1), 2256, 49.1 Hz G-1 (r145). F-0, 1272, 87.1 Hz F-2 (r60). A#(-1), 1904, 58.2 Hz A#1 (r128). F-(-1), 2544, 43.6 Hz F-1 (r144).
- **Synthesis**: the song has four low notes, the same D-0 on voices 0 to 3.

## Decisions the fixes need

- GlueMon: the fix moves every name one octave DOWN, so more notes read below C-0. The current `+1` was chosen on purpose to keep notes visible (parser comment, lines 138-144). The grid can now show notes below C-0.
- AHX/HVL: matching the editor breaks the period rule on purpose. Period 3424 would read C-1. Today neither rule holds: by period, note 1 would be C-(-1). The grid is one octave above the period name and one octave below the editor name.
- Short-wave formats: showing the heard note would be a display decision like the Ron Klaren one, not a bug fix.

## Limits

- Desire: no live proof and no heard pitch. The importer ignores per-voice pitch base, pitch offset 0x8A and modulation in the name.
- Major Tom: the 94 low rows without a hit are mostly ins 2 A-0 (896/952 written, 1 to 2 semitones up) and ins 3 G-0 (141..282, length 1400, looks like a drum). They were not traced to the instrument sequence.
- Synthesis: if the 128-byte wave holds several cycles, the note sounds higher than 18.2 Hz. Not checked.
- AHX: not captured from a render. The grid renderer was searched for a display octave for AHX/HVL (`src/components/tracker`, `src/engine/renderer`, `src/workers`); none was found.
- Printed names in the original editor: found only for AHX/HVL. `docs/formats/GlueMon.md` and `GMC.md` were listed but not read in full; a search of `GMC.md` gave no editor note names. For the other formats no editor source was found during this work, but the search was not exhaustive.
