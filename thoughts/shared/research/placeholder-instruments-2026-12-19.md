---
date: 2026-12-19
topic: Formats that load with only empty placeholder instruments
status: audit; 13 of the 21 formats in group A are fixed, see Verdicts
---
# Placeholder instruments

Trigger: the owner report "all instruments are empty" on a Speedy System song (ledger row SPEEDY-EXPORT-EMPTY-INSTRUMENTS, fixed separately).

## Method

95 files under `src/lib/import` contain `synthType: 'Synth'`. Each was sorted by whether it also builds a real instrument. Then real songs from `public/data/songs` (at most 4 per folder) went through `parseModuleToSong`, the app's load function, and the instruments that hold PCM were counted. The UADE scan was replaced by a stub, and companion files were not passed.

"Empty" means: no PCM and no voice of its own. The load route retags these placeholders as `Sampler` (song plays on a dedicated engine) or `UADEEditableSynth` (song plays on UADE); neither makes a sound from the keyboard. Where the sound data sits was read from the parser header or from the nuade C player, not decoded.

## A. Only empty instruments, the song file holds samples (21)

| Format | Placeholder at | Song checked | Instruments after load | Where the sound data is | C reader (third-party/nuade) |
|---|---|---|---|---|---|
| AProSys | `src/lib/import/formats/AProSysParser.ts:132` | `aprosys/Petter A. Urkedal/cliffs.aps` | 8 empty | sample records + 8-bit data in the module; some voices are synthesised waves | `players/aprosys` |
| Anders0land | `src/lib/import/formats/Anders0landParser.ts:303` | `anders-oland/primemover_01.hot` | 8 empty | in the module | `players/andersoland` |
| ArtAndMagic | `src/lib/import/formats/ArtAndMagicParser.ts:305` | `art-and-magic/agony-level1.aam` | 6 empty | 8SVX forms in the module | `players/artandmagic` |
| EMS | `src/lib/import/formats/EMSParser.ts:133` | `ems/ballade.song.ems` | 15 empty | behind the patterns in the module | `players/ems` |
| FashionTracker | `src/lib/import/formats/FashionTrackerParser.ts:342` | `fashion-tracker/ivory tover ii.ex` | 8 empty | in the module | `players/fashiontracker` |
| ForgottenWorlds | `src/lib/import/formats/ForgottenWorldsParser.ts:219` | `forgotten-worlds/forgotten worlds intro.fw` | 1 empty | in the module (sample table) | `players/forgottenworlds` |
| JasonBrooke | `src/lib/import/formats/JasonBrookeParser.ts:47` | `jason-brooke/ikari warriors.jb` | 1 empty | in the module (some blocks are one-cycle waves) | `players/jasonbrooke` |
| LME | `src/lib/import/formats/LMEParser.ts:204` | `leggless-music-editor/the punisher gameover.lme` | 1 empty | in the module (the C player exports them) | `players/legglessmusiceditor` |
| MCMD | `src/lib/import/formats/MCMDParser.ts:179` | `mcmd/Zymox/ep-bbsintro91.mcmd` | 22 empty | 28-byte records + data in the module | `players/mcmd` |
| ManiacsOfNoise | `src/lib/import/formats/ManiacsOfNoiseParser.ts:64, 151` | `maniacs-of-noise/unreal flying.mon` | 17 empty | in the module; some instruments are wave lists | `players/maniacsofnoise` |
| MarkII | `src/lib/import/formats/MarkIIParser.ts:217` | `mark-ii/astarrsonix.mk2` | 22 empty | in the module | `players/markii` |
| MikeDavies | `src/lib/import/formats/MikeDaviesParser.ts:283` | `mike-davies/strider.md` | 2 empty | in the module | `players/mikedavies` |
| MultiMediaSound | `src/lib/import/formats/MultiMediaSoundParser.ts:136` | `multimedia-sound/bottle popper.mms` | 31 empty | in the module: first 31 longwords are sample sizes | none found in nuade; UADE MultiMedia Sound_V1.asm |
| PSA | `src/lib/import/formats/PSAParser.ts:117` | `professional-sound-artists/test module.psa` | 8 empty | in the module; pulse-width instruments use a wave buffer | `players/professionalsoundartists` |
| PeterVerswyvelenPacker | `src/lib/import/formats/PeterVerswyvelenPackerParser.ts:226, 251, 287` | `peter-verswyvelen/Uncle Tom/zarathrusta title.pvp` | 19 empty | 31 headers + data in the module | `players/peterverswyvelen` |
| Silmarils | `src/lib/import/formats/SilmarilsParser.ts:207` | `silmarils/bostonbombclub.mok` | 3 empty | packed sample blocks in the module (at most 2 blocks: in a separate main file) | `players/silmarils` |
| SpecialFX | `src/lib/import/formats/SpecialFXParser.ts:620` | `special-fx/Jonathan Dunn/battlecommand title.jd` | 9 empty | 8SVX forms in the module | `players/specialfx` |
| SpeedyA1System | `src/lib/import/formats/SpeedyA1SystemParser.ts:160` | `speedy-a1-system/digital voyage.sas` | 10 empty | in the module | `players/speedya1system` |
| SynTracker | `src/lib/import/formats/SynTrackerParser.ts:171, 231` | `syntracker/autumn melodies.synmod` | 32 empty | in the module; instruments 1-16 are synth instruments | `players/syntracker` |
| TME | `src/lib/import/formats/TMEParser.ts:148` | `the-musical-enlightenment/64 conversion.tme` | 32 empty | in the module | `players/musicalenlightenment` |
| TomyTracker | `src/lib/import/formats/TomyTrackerParser.ts:134` | `tomy-tracker/inconvenient intro.sg` | 30 empty | in the module | `players/tomytracker` |

Sound Images (`src/lib/import/formats/SoundImagesParser.ts:31`) is mixed: `future basketball main.tw` gets 7 real samples, but `warinthegulf.tw` and `chuckie egg 2.tw` get one "UADE Audio" instrument without a sample. Reader: `players/soundimages`.

## B. Only empty instruments, the file holds short waveforms or no sound (5)

| Format | Placeholder at | Song checked | Instruments after load | Where the sound data is | C reader (third-party/nuade) |
|---|---|---|---|---|---|
| BenDaglishSID | `src/lib/import/formats/BenDaglishSIDParser.ts:167` | `ben-daglish-sid/terramex.bds` | 16 empty | wave forms only in Terramex; the late driver revision has samples (no such song on disk) | `players/bendaglishsid` |
| GlueMon | `src/lib/import/formats/GlueMonParser.ts:232` | `gluemon/gnu-song.glue` | 1 empty | short waveforms in the header, no PCM | `players/gluemon` |
| JankoMrsicFlogel | `src/lib/import/formats/JankoMrsicFlogelParser.ts:339` | `janko-mrsic-flogel/spacestation.jmf` | 2 empty | two short waveforms in the file | `players/jankomrsicflogel` |
| MajorTom | `src/lib/import/formats/MajorTomParser.ts:54` | `major-tom/pseudofever.arp` | 64 empty | one-cycle waveforms | `players/majortom` |
| DavidHanney | `src/lib/import/formats/DavidHanneyParser.ts:162` | `david-hanney/tearaway_thomas.dh` | 16 empty | sounds are in the replayer, not in the song file | `players/davidhanney` |

## C. Only empty instruments, samples are in a separate file (4)

| Format | Placeholder at | Song checked | Instruments after load | Where the sound data is | C reader (third-party/nuade) |
|---|---|---|---|---|---|
| Infogrames | `src/lib/import/formats/InfogramesParser.ts:174` | `infogrames/advantage tennis-intro.dum` | 1 empty | separate .ins file (on disk for this song; the check did not pass it to the loader) | `players/infogrames` |
| MaximumEffect | `src/lib/import/formats/MaximumEffectParser.ts:212` | `maximum-effect/MAX.DinosaurDetective jingle1` | 4 empty | separate SMP.<name> or SMP.set file (on disk) | `players/maximumeffect` |
| PierreAdane | `src/lib/import/formats/PierreAdaneParser.ts:199, 203` | `pierre-adane-packer/Ivanhoe_ivanhoe - bonus.pap` | 6 empty | separate smp.set when the module has none (not on disk for Ivanhoe) | `players/pierreadane` |
| SynthPack | `src/lib/import/formats/SynthPackParser.ts:92` | `synth-pack/centerbase soft.osp` | 1 empty | separate smp.set file (on disk) | `players/synthpack` |

## D. Not decided: the song took the UADE scan route in the check

The scan was a stub, so the instruments the app shows for these are unknown.

| Format | Placeholder at | Song tried |
|---|---|---|
| DariusZendeh | `src/lib/import/formats/DariusZendehParser.ts:110` | `darius-zendeh/crash and burn.dz` |
| PaulSummers | `src/lib/import/formats/PaulSummersParser.ts:31` | `paul-summers/everton fc - jingles.snk` |
| RobHubbardST | `src/lib/import/formats/RobHubbardSTParser.ts:210` | `rob-hubbard-st/battleships.rho` |
| SCUMM | `src/lib/import/formats/SCUMMParser.ts:158` | `scumm/zaktitle.scumm` |
| Tronic | `src/lib/import/formats/TronicParser.ts:149` | `tronic/crystal.dp` |

## E. Not decided: only placeholders in the parser, no song folder checked

- ADPCMmono: `src/lib/import/formats/ADPCMmonoParser.ts:70`
- AlcatrazPacker: `src/lib/import/formats/AlcatrazPackerParser.ts:131`
- BladePacker: `src/lib/import/formats/BladePackerParser.ts:86`
- Cinemaware: `src/lib/import/formats/CinemawareParser.ts:149`
- EMSv6: `src/lib/import/formats/EMSv6Parser.ts:269`
- Laxity: `src/lib/import/formats/LaxityParser.ts:59`
- MFP: `src/lib/import/formats/MFPParser.ts:311`
- MagneticFieldsPacker: `src/lib/import/formats/MagneticFieldsPackerParser.ts:142`
- MoshPacker: `src/lib/import/formats/MoshPackerParser.ts:72`
- NTSP: `src/lib/import/formats/NTSPParser.ts:43`
- OnEscapee: `src/lib/import/formats/OnEscapeeParser.ts:94`
- TimeTracker: `src/lib/import/formats/TimeTrackerParser.ts:108`
- TitanicsPacker: `src/lib/import/formats/TitanicsPackerParser.ts:50`
- UFO: `src/lib/import/formats/UFOParser.ts:52`

## F. Parsers that also build real instruments

Here `Synth` is an empty slot or a fallback. One to four songs of most of these folders were loaded. Songs that still came out with no PCM:

- Desire, `desire/batmanreturns.dsr` (the only song tried): 8 empty. `DesireParser.ts:257` is the fallback for "no sample found"; the C player `players/desire` exports samples.
- Dave Lowe, `dave-lowe/- unknown/raffles.dl`: 21 empty (`DaveLoweParser.ts:609`, address or length rejected). Two other songs get 6 and 19 real samples.
- Music Assembler, `thanatos.ma`: 7 instruments without PCM (2864-byte file); `baseheads.ma` gets 25 of 30. Cause not checked.
- Jason Page (`jpn.*`), Richard Joseph (`.sng` + `.ins`), Paul Robotham (`.dat` + `.ssd`): samples are in a companion file that the check did not pass.
- Quartet PSG, `flimbo's quest.sqt`: 1 empty; sound-chip format, no samples expected. Not checked against a player.

Files:


- `src/lib/import/formats/AndrewPartonParser.ts:145, 178, 189`
- `src/lib/import/formats/AshleyHoggParser.ts:248, 299`
- `src/lib/import/formats/BeathovenSynthesizerParser.ts:126, 144`
- `src/lib/import/formats/CoreDesignParser.ts:194, 203, 221, 428`
- `src/lib/import/formats/CustomMadeParser.ts:254`
- `src/lib/import/formats/DaveLoweNewParser.ts:219, 236, 258`
- `src/lib/import/formats/DaveLoweParser.ts:609, 641`
- `src/lib/import/formats/DeltaMusic1Parser.ts:384`
- `src/lib/import/formats/DesireParser.ts:247, 257`
- `src/lib/import/formats/DigiBoosterParser.ts:241`
- `src/lib/import/formats/DigitalMugicianParser.ts:485`
- `src/lib/import/formats/DigitalSonixChromeParser.ts:235`
- `src/lib/import/formats/FCBSIParser.ts:102`
- `src/lib/import/formats/FCParser.ts:983`
- `src/lib/import/formats/FredEditorParser.ts:385`
- `src/lib/import/formats/FredGrayParser.ts:153`
- `src/lib/import/formats/HowieDaviesParser.ts:88, 100`
- `src/lib/import/formats/InStereo2Parser.ts:771`
- `src/lib/import/formats/JanneSalmijarviParser.ts:98, 108`
- `src/lib/import/formats/JasonPageParser.ts:494, 523, 542`
- `src/lib/import/formats/JeroenTelParser.ts:504, 516`
- `src/lib/import/formats/JesperOlsenParser.ts:256`
- `src/lib/import/formats/JochenHippelSTParser.ts:350`
- `src/lib/import/formats/KimChristensenParser.ts:264, 273`
- `src/lib/import/formats/KrisHatlelidParser.ts:185, 194`
- `src/lib/import/formats/MarkCookseyParser.ts:406, 480`
- `src/lib/import/formats/MartinWalkerParser.ts:339, 349`
- `src/lib/import/formats/MaxTraxParser.ts:158`
- `src/lib/import/formats/MedleyParser.ts:215`
- `src/lib/import/formats/NickPellingPackerParser.ts:177`
- `src/lib/import/formats/NovoTradePackerParser.ts:198, 209`
- `src/lib/import/formats/PaulRobothamParser.ts:218, 228`
- `src/lib/import/formats/PaulShieldsParser.ts:194, 228, 255, 266`
- `src/lib/import/formats/PaulTongeParser.ts:208`
- `src/lib/import/formats/QuartetParser.ts:545, 558`
- `src/lib/import/formats/RichardJosephParser.ts:318, 339`
- `src/lib/import/formats/RiffRaffParser.ts:89, 101`
- `src/lib/import/formats/SoundMasterParser.ts:169`
- `src/lib/import/formats/SoundMonParser.ts:746`
- `src/lib/import/formats/SoundPlayerParser.ts:262`
- `src/lib/import/formats/SteveBarrettParser.ts:285`
- `src/lib/import/formats/SunTronicParser.ts:291, 311, 322, 495`
- `src/lib/import/formats/ThomasHermannParser.ts:179, 187`
- `src/lib/import/formats/WallyBebenParser.ts:315, 332, 350`

## Verdicts, batch 1 (2026-12-19, session 0b7c13)

No shared layer could fix several formats: each has its own sample table. Shared parts are `AMIGA_RATE_AT_C2` in `AmigaUtils.ts` and the test helper `src/lib/import/__tests__/helpers/playerInstruments.ts`. Every reader follows the C player in `third-party/nuade/players/<format>/`. The result was compared with a dump from that C code for every song on disk.

| Format | Verdict | Songs compared | Result |
|---|---|---|---|
| SynTracker | fixed, fd0b3464d7 | 16 | 16 to 26 samples per song, identical. Synth instruments 1-16 get their 32-byte start wave, looped; the player's wave morph and filter are not in the sample. Only named slots without data stay empty (the message of commit fd0b3464d7 wrongly says synth instruments stay empty). Cell byte 0xFF is the player's COLUMN_KEEP, not a missing instrument. |
| EMS | fixed, f02b65d43a | 2 | `ballade` 1, `je taime` 6, identical. `perception.ems` is refused as "Not an EMS module", as before (EMSv6). |
| TME | fixed, be3aaf2bdb | 2 | 7 of 7 in both songs, identical. |
| ArtAndMagic | fixed, a8fc1d0bd7 | 2 | `agony-level2` 6, `agony-level1` 6, identical except the first bytes of sample 1, where the player's init writes its address table; the reader keeps the file bytes. Level 1 ids 7, 8, 10, 12 and 100 are not selected by the song and are left out. |
| AProSys | fixed, bf596cca6a | 30 | 0 to 4 samples per song, identical. Most songs use only generated waves; those instruments have no PCM in the file and stay empty. |

Remaining in group A after batch 2: ManiacsOfNoise, MultiMediaSound, PSA, PeterVerswyvelenPacker, Silmarils, SpecialFX, SpeedyA1System, TomyTracker; also the mixed Sound Images.

## Verdicts, batch 2 (2026-12-19, session 0b7c13, agent a1d5be7e)

Expected values come from each player's own C code (`*_instrument_pcm` in third-party/nuade/players/<format>/), dumped to number, bytes, loop and md5.

STATE: committed, not pushed: Anders0land 5be93f8d64, FashionTracker 924f85ce29, ForgottenWorlds 84a28aff2c, JasonBrooke f0ea285cca, LME 5923ac3cc3, MCMD 527fa655a9, MarkII e9e0db59a9, MikeDavies aeff03608e. Not heard by the owner yet.

| Format | Songs compared | Samples per song in the player |
|---|---|---|
| Anders0land | 4 | 8, 3, 8, 1. `primemover 07.hot` is a truncated file; missing bytes are zero, as the player pads them. |
| FashionTracker | 1 | 16 |
| ForgottenWorlds | 3 | 5, 6, 4 |
| JasonBrooke | 5 | feud 5, ikari warriors 11 (two copies), pacland 27, world darts 8 |
| LME | 1 | 2 |
| MCMD | 5 | samples in the file: 8, 36, 8, 51, 37. An instrument is a sequence that can play several samples; it gets the sample and pitch heard on most ticks (first of equals). That is our choice, not a player fact. `endless piracy crack intro` instrument 7 stays empty: its sample 36 is past the end of the file. |
| MarkII | 1 | astarrsonix 22 |
| MikeDavies | 1 | strider 7 |

ManiacsOfNoise is not started. The C reader is `mon_instrument_pcm` (mon_module.c:306); grid number = index + 1, and the grid note already comes from the tuned period, so 8287 Hz at C-2 should be right. The player gives gyroscope 12 samples and unreal flying 17.

## Verdicts, batch 3 (2026-12-23, agent w10inst)

STATE: uncommitted, not heard by the owner. Compared with a native dump of each C player: 387 samples in 52 songs, no difference in bytes, loops or names. MultiMediaSound has no C player; its rows follow the assembly layout. The Special FX pitch per instrument is derived from the player source, not compared with a dump. Found on the way and fixed: `pcm8ToWAV` in `AmigaUtils.ts` interpolated signed bytes as unsigned for rates below 8000 Hz, for every format that uses it.

| Format | Songs | Instruments with a sample |
|---|---|---|
| ManiacsOfNoise | 6 | 3, 15, 12, 12, 17, 30 (all used ones) |
| PeterVerswyvelenPacker | 8 of 12 | 1 to 12. Four songs (ziriax ingame, jingle, level 1, level 2) are refused by the importer and by the C player alike. |
| PSA | 2 | 5 of 8, 2 of 7. The rest are pulse-width instruments or have no data. |
| SpeedyA1System | 1 | 10 of 10 |
| TomyTracker | 2 | 13, 7 of 31 slots |
| SpecialFX | 32 | every instrument the grid uses. Pitch per instrument from its base note; an instrument with the no-transpose flag still shows transposed notes in the grid. |
| MultiMediaSound | 1 | 9 of 31 slots |

Left as they are: Silmarils (a script in the song sets the note base, the sample slots and the instrument number; needs `sil_script.c` ported), Sound Images (`parseSoundImagesFile` has no caller, the song comes from the UADE scan), Special FX for the Atari ST (YM2149, no samples).

## Verdicts, batch 4 (2026-12-24, agent groupdinst)

STATE: uncommitted, not heard by the owner. This settles section D. Compared with a native dump of each C player: 51 samples in 5 songs, no difference in bytes or loops (none of these formats has sample names).

| Format | Songs | Instruments with a sample |
|---|---|---|
| Tronic | 2 | 11 of 12, 9 of 10. A waveform instrument gets the first waveform of its list, looped. The empty slot has length 0. |
| SCUMM | 1 | 11 of 11 used ones. Pitch per instrument from the middle deviation of its notes from the grid (the song tunes them 15 to 40 cents off). Instruments 5 and 10 bend, so a key is up to 49 cents from a single event. |
| PaulSummers | 1 (two copies) | 6 of 6. The player's period table lies up to 23 cents below the grid's, so a key is that much sharper than the song. |
| DariusZendeh | 1 | 14 of 14 (number 1 is a silent 2-byte sample). The song repeats a sample until the row's stop flag; the key plays it once, as nuade exports it. |

Left as it is: Rob Hubbard ST. It is a YM2149 player on Paula and exports no samples. An instrument number ($C0-$CF) selects a semitone list, not a sound; the sound is a 4-word wave fixed per voice (`tones` in `robhubbardst.c` hardware_init). In `battleships.rho` instrument 1 plays on channels 2 and 3, which have different waves, so no single sample belongs to it.

Not in any sample: volume envelopes, vibrato, arpeggios and the later waveforms of a Tronic list. SCUMM files of a driver version without a decoded grid still open without instruments.

## Verdicts, batch 5 (2026-12-24, agent groupbcinst)

STATE: uncommitted, not heard by the owner. Groups B and C. Sounds come from the C player of each format (`nuadeSongSamples`), companion files through the existing load route. Test: `src/lib/import/__tests__/amigaPlayerSamplesBC.test.ts` (result: ledger row SILENT-KEYS-GROUPS-BC).

| Format | Songs | Instruments with a sample |
|---|---|---|
| Infogrames | 1 | 13 of 13. Already done before this batch (481cfe29a7), only the test is new. |
| MaximumEffect | 1 | 4 of 4, from `SMP.set` |
| SynthPack | 1 | 54 of 64 slots, from `smp.set`. The note offset of a set entry is in the layout's `playTranspose`, not in the sample rate. |
| BenDaglishSID | 1 | 7. Instrument 3 plays a muted record in the song too and stays empty. Rate times 1712/240, from the driver's period table. |
| JankoMrsicFlogel | 1 | 2 of 2. Wave B plays at 16 times the table period in this driver version. |
| DavidHanney | 1 | 15 of 15, the player's sounds 1 to 15. Sound 0 has no instrument number (0 in the grid is no instrument). |
| MajorTom, GlueMon | 1 each | Own synths (`MajorTomSynth`, `GlueMonSynth`) before this batch (259f7894af). |

Not done: PierreAdane (Ivanhoe is not on disk).

Not in any sample: envelopes, vibrato, arpeggios and wave sweeps. In Terramex the order list of voice 1 remaps commands 0 and 6 during the song; the instruments keep the sound of the start. The one-shot samples of later Ben Daglish SID drivers stay empty: no such song on disk proves them.

## Verdicts, batch 6 (2026-12-24, agent groupeinst)

STATE: uncommitted, tests queued and not yet run, not reachable from the app (see below). Group E. All 14 detectors ran over 65760 files of the repository (`public/data/songs`, `test-data`, `src`, `thoughts`, `tools`, `third-party/nuade`, `server`; files over 3 MB skipped). Only EMSv6 has a song.

| Format | Songs | Verdict |
|---|---|---|
| EMSv6 | 1 (`ems/perception.ems`) | 9 of 9 instruments, through `nuadeSongSamples`, as an optional third argument of `parseEMSv6File`. Test: `src/lib/import/__tests__/amigaPlayerSamplesE.test.ts`. |
| ADPCMmono, AlcatrazPacker, BladePacker, Cinemaware, Laxity, MFP, MagneticFieldsPacker, MoshPacker, NTSP, OnEscapee, TimeTracker, UFO | 0 | Skipped: no song. The one Laxity hit is a PNG that passes by its `pt.` prefix. |
| TitanicsPacker | 0 | Skipped: no song. Its weak detector accepts 1938 files, none of them with a TITS. name; those looked at belong to other formats. |

EMSv6:

- The records hold patch data with an `EINS` tag, neither `8SVX` nor `SYN`. The original player (third-party/uade-3.05/players/EMS-6, 0x3b30-0x3c12) and the C port (`e6_module_sample`) both play such a record raw and once. The true sound is therefore a noise click of 2 to 6 ms, in the song and on a key.
- Rate: the mixer reads 4 * 3579264 / period bytes a second (emsv6_mixer.c), four times the Paula rate of the note, so the tuning is 4 * 3579264 / 3546895. Measured in nuade with a 25-byte sine in place of the record: note 32 (period 285) gives 1990 Hz, predicted 2009 Hz.
- The grid names the note by its period (428 = C-2), but the sound is two octaves above that period's Paula rate. Notes were left alone.
- NOT WIRED: the `ems` branch of `AmigaFormatParsers.ts` asks only `isEMSFormat` (EMS 1.24). A v6 song falls through to the UADE scan, and no load route calls `parseEMSv6File`, so neither these instruments nor its editable grid reach the app. Wiring it replaces the grid shown for perception.ems, which the brief excluded.
