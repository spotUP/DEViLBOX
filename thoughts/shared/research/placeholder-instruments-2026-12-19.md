---
date: 2026-12-19
topic: Formats that load with only empty placeholder instruments
status: audit, nothing here is fixed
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
