---
date: 2026-12-24
topic: Do order-list edits reach the playing engine and the exported file, per whole-song format
tags: [export, order-list, whole-song-engines, face-the-music]
status: complete for the measured rows; unmeasured formats are marked
---

# Order-list edits in formats played by a whole-song engine

## Result

- Measured formats: 138. The exported file carries the edited order in 29 (9 before, 20 through `src/lib/export/orderTables.ts`); 107 write the loaded order; 2 are unclear.
- Of the measured formats 2 gave a warning that names the order. The rest lose the edit without a word.
- Read from code only: 25.
- Column (a) shows the state after the fix of 2026-12-24. Before it, an order edit alone did not count as an edit for Play in any row measured with a matching control.

## How it was measured

A temporary vitest file (deleted) loaded one real song per entry of the exporter fixture table
(`src/lib/export/__tests__/exporterFixtures.map.ts`) and one song from every folder of `public/data/songs` the table
does not use. For each it took the engine from the engine registry (`playingDescriptor`) and the exporter from the
export router (`selectNativeExporter`). It then made three order edits, each on its own: two unequal neighbours swapped,
the last position removed, the first position repeated. It exported, parsed the file again and compared note and
instrument, row by row in playing order, with the expected song. A control export of the unedited song had to match.

Column (b) is this measurement. Column (a) follows from `editedModuleForPlay`, which builds the module for Play from
the same export: a format whose export drops the order cannot play it either. Column (a) is not a listening test.
Klystrack was exported without a running engine, which then returns the loaded file; with the engine running it is not measured.
For Face The Music alone the live audio is compared sample for sample, in `src/engine/__tests__/faceTheMusicOrderEdit.test.ts`.

Not covered: formats played by libopenmpt (their order goes through `OpenMPTEditBridge`), Furnace formats, and formats
whose song did not open in the test environment and that have no row below.

## Table

Column (c) is a warning in the export result that names the order or its positions.

| Format | Engine | Exporter | (a) Playing engine | (b) Exported file | (c) Refused with a warning | Evidence |
|---|---|---|---|---|---|---|
| amosMusicBank | UADEEditable | layoutExporter | yes: next Play (fixture has one position: only a repeat measured) | yes | no | measured: mosMusicBank.abk |
| faceTheMusic | Nuade (facethemusic) | layoutExporter | yes: while playing and next Play | yes | warning: Face The Music saves only the patterns in the order list; 1 left out. | measured: face-the-music |
| gameMusicCreator | GmcReplayer | layoutExporter | yes: while playing and next Play | yes | no | measured: game-music-creator |
| ims | UADEEditable | layoutExporter | yes: next Play | yes | no | measured: images-music-system |
| jamCracker | JamCracker | jamcracker | yes: next Play | yes | no | measured: jam, jamcracker |
| quadraComposer | QuadraComposerReplayer | layoutExporter | yes: next Play | yes | no | measured: quadra-composer |
| sawteeth | Sawteeth | sawteeth | yes: while playing and next Play | yes | warning: Sawteeth export rewrote the song structure (parts not shared, loop points and break points reset): pattern ord | measured: sawteeth |
| soundfx | SoundFxReplayer | layoutExporter | yes: while playing and next Play (fixture has one position: only a repeat measured) | yes | no | measured: soundfx |
| tcbTracker | UADEEditable | layoutExporter | yes: next Play | yes | no | measured: tcb-tracker |
| actionamics | ActionamicsReplayer | actionamics | no | no, the loaded order is written | no | measured: actionamics |
| activisionPro | ActivisionProReplayer | activisionPro | no | no, the loaded order is written | no | measured: activision-pro |
| amComposer | Nuade (amcomposer) | layoutExporter | no | no, the loaded order is written | no | measured: amc |
| anders0land | Nuade (andersoland) | layoutExporter | no | no, the loaded order is written | no | measured: anders-oland |
| aProSys | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: aprosys |
| artAndMagic | Nuade (artandmagic) | layoutExporter | no | no, the loaded order is written | no | measured: art-and-magic |
| artOfNoise | ArtOfNoise | artOfNoise | yes (2026-12-24, orderTables.ts) | no, the loaded order is written | no | measured: art-of-noise |
| ashleyHogg | Nuade (ashleyhogg) | layoutExporter | no | no, the loaded order is written | no | measured: ashley-hogg |
| beathoven | Nuade (beathoven) | layoutExporter | no | no, the loaded order is written | no | measured: beathoven-synthesizer |
| benDaglishSID | Nuade (bendaglishsid) | layoutExporter | no | no, the loaded order is written | no | measured: ben-daglish-sid |
| coreDesign | Nuade (coredesign) | layoutExporter | no | no, the loaded order is written | no | measured: core-design |
| cpsycle | Cpsycle | cpsycle | no | no, the loaded order is written | no | measured: psycle |
| customMade | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: custommade |
| daveLowe | Nuade (davelowe) | layoutExporter | no | no, the loaded order is written | no | measured: dave-lowe, dave-lowe-new |
| davidHanney | Nuade (davidhanney) | layoutExporter | no | no, the loaded order is written | no | measured: david-hanney |
| deltaMusic1 | Nuade (deltamusic1) | layoutExporter | no | no, the loaded order is written | no | measured: delta-music |
| deltaMusic2 | DeltaMusic2Replayer | layoutExporter | no | no, the loaded order is written | no | measured: delta-music-2 |
| desire | UADEEditable | layoutExporter | no | unclear: the unedited song does not re-read the same either | no | measured: desire |
| digitalMugician | DigMugReplayer | layoutExporter | no | no, the loaded order is written | no | measured: digital-mugician, digital-mugician-2 |
| digitalSonixChrome | Nuade (dsc) | layoutExporter | no | no, the loaded order is written | no | measured: digital-sonix-and-chrome |
| dirkBialluch | Nuade (dirkbialluch) | layoutExporter | no | no, the loaded order is written | no | measured: dirk-bialluch |
| dss | DssReplayer | dss | no | no, the loaded order is written | no | measured: digital-sound-studio |
| dynamicSynthesizer | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: dynamic-synthesizer |
| earAche | Nuade (earache) | layoutExporter | no | no, the loaded order is written | no | measured: earache |
| ems | Nuade (ems) | layoutExporter | yes (2026-12-24, orderTables.ts) | no, the loaded order is written | no | measured: ems |
| emsv6 | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: ems |
| eupmini | Eupmini | eupmini | no | no, the loaded order is written | no | measured: euphony |
| fashionTracker | Nuade (fashiontracker) | layoutExporter | no | no, the loaded order is written | no | measured: fashion-tracker |
| fcBsi | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: future-composer-bsi |
| forgottenWorlds | Nuade (forgottenworlds) | layoutExporter | no | no, the loaded order is written | no | measured: forgotten-worlds |
| fredEditor | FredReplayer2 | fredEditor | no | no, the loaded order is written | no | measured: fredmon |
| fredGray | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: fred-gray |
| futureComposer | FutureComposerReplayer | fc | yes (2026-12-24, orderTables.ts) | no, the loaded order is written | no | measured: future-composer-1.3, future-composer-1.4 |
| futurePlayer | FuturePlayer | layoutExporter | no | no, the loaded order is written | no | measured: future-player |
| glueMon | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: gluemon |
| hippelCoSo | Nuade (hippel) | hippel | no | no, the loaded order is written | no | measured: hippel-coso |
| hivelyAHX | Hively | hively | yes (2026-12-24, orderTables.ts) | no, the loaded order is written | no | measured: ahx |
| hivelyHVL | Hively | hively | yes (2026-12-24, orderTables.ts) | no, the loaded order is written | no | measured: hivelytracker |
| howieDavies | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: noiserunner |
| howieDavies | Nuade (howiedavies) | layoutExporter | no | no, the loaded order is written | no | measured: howie-davies |
| iffSmus | Sonix | layoutExporter | no | no, the loaded order is written | no | measured: iff-smus, sonix |
| infogrames | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: infogrames |
| inStereo1 | Nuade (instereo1) | inStereo1 | yes (2026-12-24, orderTables.ts) | no, the loaded order is written | no | measured: instereo! |
| inStereo2 | InStereo2Replayer | layoutExporter | yes (2026-12-24, orderTables.ts) | no, the loaded order is written | no | measured: instereo!-2.0 |
| ixalance | Ixalance | ixalance | no | no, the loaded order is written | no | measured: ixs |
| jankoMrsicFlogel | Nuade (jankomrsicflogel) | layoutExporter | no | no, the loaded order is written | no | measured: janko-mrsic-flogel |
| jasonBrooke | Nuade (jasonbrooke) | layoutExporter | no | no, the loaded order is written | no | measured: jason-brooke |
| jeroenTel | Nuade (jeroentel) | layoutExporter | no | no, the loaded order is written | no | measured: jeroen-tel |
| jesperOlsen | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: jesper-olsen |
| jochenHippelST | HippelSt | layoutExporter | no | no, the loaded order is written | no | measured: hippel-st, hippel-st-coso |
| jxs | JxsReplayer | jxs | no | no, the loaded order is written | no | measured: jaytrax |
| klystrack | Klystrack | klystrack | no | no, the loaded order is written | no | measured: klystrack |
| kris | UADEEditable | layoutExporter | yes (2026-12-24, orderTables.ts) | no, the loaded order is written | no | measured: chiptracker, chuck-biscuits |
| krisHatlelid | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: kris-hatlelid |
| layoutExporter | DavidWhittakerReplayer | layoutExporter | no | no, the loaded order is written | no | measured: david-whittaker |
| lme | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: leggless-music-editor |
| majortom | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: major-tom |
| maniacsOfNoise | Nuade (maniacsofnoise) | layoutExporter | no | no, the loaded order is written | no | measured: maniacs-of-noise |
| markCooksey | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: mark-cooksey, mark-cooksey-old |
| markII | Nuade (markii) | layoutExporter | no | no, the loaded order is written | no | measured: mark-ii |
| maximumEffect | Nuade (maximumeffect) | layoutExporter | no | no, the loaded order is written | no | measured: maximum-effect |
| maxTrax | MaxTrax | maxTrax | no | no, the loaded order is written | no | measured: maxtrax |
| mcmd | Nuade (mcmd) | layoutExporter | no | no, the loaded order is written | no | measured: mcmd |
| mdx | Mdxmini | mdx | no | no, the loaded order is written | no | measured: mdx |
| med_mmd0 | UADEEditable | med | yes (2026-12-24, orderTables.ts) | no, the loaded order is written | no | measured: octamed-mmd0 |
| med_mmd1 | UADEEditable | med | yes (2026-12-24, orderTables.ts) | no, the loaded order is written | no | measured: octamed-mmd1 |
| medley | Nuade (medley) | layoutExporter | no | no, the loaded order is written | no | measured: medley |
| mikeDavies | Nuade (mikedavies) | layoutExporter | no | no, the loaded order is written | no | measured: mike-davies |
| mmdc | Nuade (mmdc) | med | no | no, the loaded order is written | no | measured: octamed-mmdc |
| monotone | MonotoneReplayer | monotone | no | no, the loaded order is written | no | measured: ests__ |
| multiMediaSound | UADEEditable | layoutExporter | yes (2026-12-24, orderTables.ts) | no, the loaded order is written | no | measured: multimedia-sound |
| musicAssembler | MusicAssembler | layoutExporter | no | no, the loaded order is written | no | measured: music-assembler |
| musicLine | MusicLine | layoutExporter | no | unclear: the unedited song does not re-read the same either | no | measured: musicline-editor |
| musicMaker | MusicMaker | musicMaker | no | no, the loaded order is written | no | measured: music-maker-4v |
| oktalyzer | OktalyzerReplayer | oktalyzer | yes (2026-12-24, orderTables.ts) | no, the loaded order is written | no | measured: oktalyzer |
| organya | Organya | organya | no | no, the loaded order is written | no | measured: organya |
| paulRobotham | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: paul-robotham |
| paulShields | Nuade (paulshields) | layoutExporter | no | no, the loaded order is written | no | measured: paul-shields |
| paulSummers | Nuade (paulsummers) | layoutExporter | no | no, the loaded order is written | no | measured: paul-summers |
| peterVerswyvelenPacker | Nuade (peterverswyvelen) | layoutExporter | no | no, the loaded order is written | no | measured: peter-verswyvelen |
| pierreAdane | Nuade (pierreadane) | layoutExporter | no | no, the loaded order is written | no | measured: pierre-adane-packer |
| piyoPiyo | PiyoPiyo | piyoPiyo | no | no, the loaded order is written | no | measured: studio-pixel---piyopiyo |
| pmd | Pmdmini | pmd | no | no, the loaded order is written | no | measured: pmd |
| preTracker | PreTracker | preTracker | no | no, the loaded order is written | no | measured: pretracker |
| proTrekkr | ProTrekkr | proTrekkr | no | no, the loaded order is written | no | measured: noisetrekker, noisetrekker-2, protrekkr, protrekkr-2 |
| psa | Nuade (professionalsoundartists) | layoutExporter | no | no, the loaded order is written | no | measured: professional-sound-artists |
| pt41 | ProTracker4 | layoutExporter | yes (2026-12-24, orderTables.ts) | no, the loaded order is written | no | measured: mod |
| pumaTracker | PumaTracker | pumaTracker | yes (2026-12-24, orderTables.ts) | no, the loaded order is written | no | measured: pumatracker |
| quartetPcm | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: quartet |
| quartetSt | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: quartet-st |
| richardJoseph | Nuade (richardjoseph) | layoutExporter | no | no, the loaded order is written | no | measured: richard-joseph |
| riffRaff | Nuade (riffraff) | layoutExporter | no | no, the loaded order is written | no | measured: riff-raff |
| robHubbard | Nuade (robhubbard) | layoutExporter | no | no, the loaded order is written | no | measured: rob-hubbard |
| ronKlaren | RonKlarenReplayer | layoutExporter | no | no, the loaded order is written | no | measured: ron-klaren |
| scumm | Nuade (scumm) | layoutExporter | no | no, the loaded order is written | no | measured: scumm |
| seanConnolly | Nuade (seanconnolly) | layoutExporter | no | no, the loaded order is written | no | measured: sean-connolly |
| seanConran | Nuade (seanconran) | layoutExporter | no | no, the loaded order is written | no | measured: sean-conran |
| sidmon1 | SidMon1Replayer | layoutExporter | no | no, the loaded order is written | no | measured: bugmon, sidmon-1 |
| sidMon2 | Nuade (sidmon2) | sidMon2 | no | no, the loaded order is written | no | measured: sidmon-2 |
| silmarils | Nuade (silmarils) | layoutExporter | no | no, the loaded order is written | no | measured: silmarils |
| sonicArranger | Nuade (sonicarranger) | layoutExporter | yes (2026-12-24, orderTables.ts) | no, the loaded order is written | no | measured: sonic-arranger |
| sonicArrangerSas | Nuade (speedya1system) | layoutExporter | no | no, the loaded order is written | no | measured: speedy-a1-system |
| soundControl | SoundControlReplayer | layoutExporter | yes (2026-12-24, orderTables.ts) | no, the loaded order is written | no | measured: soundcontrol |
| soundFactory | SoundFactory2Replayer | layoutExporter | no | no, the loaded order is written | no | measured: soundfactory |
| soundMaster | Nuade (soundmaster) | layoutExporter | no | no, the loaded order is written | no | measured: sound-master, sound-master-ii-v1, sound-master-ii-v3 |
| soundMon | Nuade (soundmon) | soundMon | yes (2026-12-24, orderTables.ts) | no, the loaded order is written | no | measured: bp-soundmon-2, bp-soundmon-3 |
| soundPlayer | Nuade (scottjohnston) | layoutExporter | no | no, the loaded order is written | no | measured: scott-johnston |
| soundProgrammingLanguage | Nuade (spl) | layoutExporter | no | no, the loaded order is written | no | measured: sound-programming-language |
| specialFX | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: special-fx, special-fx-st |
| speedySystem | Nuade (speedysystem) | layoutExporter | no | no, the loaded order is written | no | measured: speedy-system |
| steveBarrett | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: steve-barrett |
| steveTurner | SteveTurner | layoutExporter | no | no, the loaded order is written | no | measured: jason-page-old, steve-turner |
| sunTronic | SunTronicSong | layoutExporter | no | no, the loaded order is written | no | measured: suntronic |
| synthDream | Nuade (synthdream) | layoutExporter | no | no, the loaded order is written | no | measured: synth-dream |
| synthesis | SynthesisReplayer | layoutExporter | yes (2026-12-24, orderTables.ts) | no, the loaded order is written | no | measured: synthesis |
| synthPack | Nuade (synthpack) | layoutExporter | no | no, the loaded order is written | no | measured: synth-pack |
| synTracker | Nuade (syntracker) | synTracker | no | no, the loaded order is written | no | measured: syntracker |
| tfmMusicMaker | TFM | tfmMusicMaker | no | no, the loaded order is written | no | measured: tfm-music-maker |
| tfmx | TFMXModule | layoutExporter | no | no, the loaded order is written | no | measured: tfmx |
| tfmx7v | Hippel | layoutExporter | no | no, the loaded order is written | no | measured: hippel, hippel-7v |
| thomasHermann | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: thomas-hermann |
| timFollin | Nuade (timfollin) | layoutExporter | no | no, the loaded order is written | no | measured: follin-player-ii |
| tme | Nuade (musicalenlightenment) | layoutExporter | no | no, the loaded order is written | no | measured: the-musical-enlightenment |
| tomyTracker | Nuade (tomytracker) | layoutExporter | yes (2026-12-24, orderTables.ts) | no, the loaded order is written | no | measured: tomy-tracker |
| tonyWilliams | Nuade (soundimages) | layoutExporter | no | no, the loaded order is written | no | measured: sound-images |
| tronic | Nuade (tronic) | layoutExporter | no | no, the loaded order is written | no | measured: tronic |
| uade_vss | UADEEditable | layoutExporter | no | no, the loaded order is written | no | measured: voodoo, voodoo-supreme |
| wallyBeben | Nuade (wallybeben) | layoutExporter | no | no, the loaded order is written | no | measured: wally-beben |
| zoundMonitor | UADEEditable | layoutExporter | yes (2026-12-24, orderTables.ts) | no, the loaded order is written | no | measured: zoundmonitor |
| amigaHybrid | AmigaHybrid | AmigaHybridExporter.ts:35 | yes (own subscriber in useTrackerStore.ts) | yes | no | read from code |
| beRoTracker | BeRoTrackerReplayer | BeRoTrackerExporter.ts:30 | no | yes | over 256 positions | read from code |
| t0ast | T0astReplayer | T0astExporter.ts:30 | no | yes | over 256 positions | read from code |
| dtl (Drum Traker) | not checked | DtlExporter.ts:17 | not checked | yes | no | read from code |
| a2m | not checked | A2mExporter.ts:52 | not checked | yes | no | read from code |
| AdPlug family | not checked | AdPlugExporter.ts:155 | not checked | order is passed to the writer; per format not checked | not checked | read from code |
| digiBoosterPro | not checked | DigiBoosterProExporter.ts:318 | not checked | yes, at most 256 | no | read from code |
| digiBooster | not checked | DigiBoosterExporter.ts:57 | not checked | yes, at most 128 | no | read from code |
| startrekkerAM | not checked | StartrekkerAMExporter.ts:150 | not checked | yes, at most 128 | no | read from code |
| strc | Aylet | StrcExporter.ts:19 | no | no | yes, in the export | read from code |
| buz | BuzReplayer | BuzExporter.ts | no | no, the exporter file never reads the order | no | read from code |
| cheeseCutter | own SID engine | CheeseCutterExporter.ts | no | no, the exporter file never reads the order | no | read from code |
| dariusZendeh | not checked | DariusZendehExporter.ts | no | no, the exporter file never reads the order | no | read from code |
| jasonPage | not checked | JasonPageExporter.ts | no | no, the exporter file never reads the order | no | read from code |
| kdm | KdmReplayer | KdmExporter.ts | no | no, the exporter file never reads the order | no | read from code |
| midiLoriciel | EaglePlayer | MIDILoricielExporter.ts | no | no, the exporter file never reads the order | no | read from code |
| piece | PieceReplayer | PieceExporter.ts | no | no, the exporter file never reads the order | no | read from code |
| pt3 | Aylet | Pt3Exporter.ts | no | no, the exporter file never reads the order | no | read from code |
| pxtone | Pxtone | PxtoneExporter.ts | no | no, the exporter file never reads the order | no | read from code |
| robHubbardST | not checked | RobHubbardSTExporter.ts | no | no, the exporter file never reads the order | no | read from code |
| sidWizard | own SID engine | SIDWizardExporter.ts | no | no, the exporter file never reads the order | no | read from code |
| stoneTracker | StoneTracker | StoneTrackerExporter.ts | no | no, the exporter file never reads the order | no | read from code |
| symphoniePro | Symphonie | SymphonieProExporter.ts | no | no, the exporter file never reads the order | no | read from code |
| v2m | V2M | V2MExporter.ts | no | no, the exporter file never reads the order | no | read from code |
| voices8 | Voices8Replayer | Voices8Exporter.ts | no | no, the exporter file never reads the order | no | read from code |

## Fixed on 2026-12-24

- Face The Music has no order list. The replayer runs each channel's stream over measures times rows
  (`facethemusic-wasm/src/facethemusic.c:991` and `:1292`). The export now writes the measures in playing order.
  The row count is 16 bits, so a longer order is refused with the refused-edit warning.
- Game Music Creator, Sound FX, Quadra Composer, JamCracker, TCB Tracker, Images Music System, AMOS Music Bank and
  Sawteeth already exported the order. An order edit now also counts as an edit for Play.

## Groups by what the file holds (2026-12-24)

Read from each format's importer. "Not checked" means exactly that.

| Group | Count of the 127 | Done | Left |
|---|---|---|---|
| One order list or position table with a length field | 31 | 20 | 11 |
| Lists per voice, or no order list: the song order is only how the grid cuts the voices | 21 | 0 | 21 |
| One list, but walked in a special way | 2 | 0 | 2 |
| Not checked | 73 | 0 | 73 |

- Done: synthesis, inStereo1, inStereo2, sonicArranger, soundMon, futureComposer, pumaTracker, kris, soundControl, zoundMonitor, hivelyAHX, hivelyHVL, oktalyzer, med_mmd0, med_mmd1, tomyTracker, ems, multiMediaSound, artOfNoise, pt41.
- Order list, left: hippelCoSo, tfmx, tfmx7v, digitalMugician, activisionPro, actionamics, dss, mmdc, fashionTracker, monotone, tronic. dss has no pattern layout id to hang the step on; hippelCoSo has a sub-song
  choice; the room of the fashionTracker list lies in player code and is not known; the others are not started.
- Per voice or no list: deltaMusic1, deltaMusic2, sidmon1, sidMon2, soundFactory, fredEditor, fredGray, customMade, scumm, lme, quartetPcm, quartetSt, sunTronic, medley, musicMaker, piyoPiyo, organya, fcBsi, emsv6, amComposer, benDaglishSID. A position cannot be written by itself: every voice's list or stream must be
  laid out again. benDaglishSID has no provable order field.
- Special walk: aProSys, earAche.
- Not checked: anders0land, artAndMagic, ashleyHogg, beathoven, coreDesign, cpsycle, daveLowe, davidHanney, digitalSonixChrome, dirkBialluch, dynamicSynthesizer, eupmini, forgottenWorlds, futurePlayer, glueMon, howieDavies, howieDavies, iffSmus, infogrames, ixalance, jankoMrsicFlogel, jasonBrooke, jeroenTel, jesperOlsen, jochenHippelST, jxs, klystrack, krisHatlelid, layoutExporter, majortom, maniacsOfNoise, markCooksey, markII, maximumEffect, maxTrax, mcmd, mdx, mikeDavies, musicAssembler, paulRobotham, paulShields, paulSummers, peterVerswyvelenPacker, pierreAdane, pmd, preTracker, proTrekkr, psa, richardJoseph, riffRaff, robHubbard, ronKlaren, seanConnolly, seanConran, silmarils, sonicArrangerSas, soundMaster, soundPlayer, soundProgrammingLanguage, specialFX, speedySystem, steveBarrett, steveTurner, synthDream, synthPack, synTracker, tfmMusicMaker, thomasHermann, timFollin, tme, tonyWilliams, uade_vss, wallyBeben.

Shared way: before this there was none, each working exporter wrote its own list. `writeOrder` runs once behind all
exporters in `nativeExportRouter.ts`. `ORDER_TABLES` names per layout id where the list, its length and the pointers behind
it are. A position is a copy of the loaded one that plays the same pattern. Too many positions, a new pattern, removed
patterns and a table shared with another song in the file are refused with a warning; the file then keeps the loaded order.
Test: `src/lib/export/__tests__/orderEditsReachExport.test.ts`.

## What the rest needs

- Formats marked "no, the loaded order is written": the exporter must write the format's own position list, or lay the
  tracks out again where voices have separate track lists. Each needs its replayer read first. Then its layout id goes
  into `ORDER_EXPORTING_LAYOUTS` in `src/stores/useTrackerStore.ts`.
- Until then one shared check could warn: the exporters that write the order are known, so the order edit itself can be
  refused for the others. That changes behaviour in most formats and was not done here.
- BeRoTracker and T0AST: the exporter writes the order; measure, then add them to the same subscriber.
- MusicLine: each channel has its own track table, so the shared order list may not describe the song (not checked).
- MusicLine, Desire and the ProTrekkr 2 fixture: the unedited song does not re-read the same in this measurement. Find out why first.
- Sonix and IFF SMUS: a swap changed 2 rows, a removed or repeated position was ignored.

Formats measured as losing the edit: actionamics, activisionPro, amComposer, anders0land, aProSys, artAndMagic, artOfNoise, ashleyHogg, beathoven, benDaglishSID, coreDesign, cpsycle, customMade, daveLowe, davidHanney, deltaMusic1, deltaMusic2, digitalMugician, digitalSonixChrome, dirkBialluch, dss, dynamicSynthesizer, earAche, ems, emsv6, eupmini, fashionTracker, fcBsi, forgottenWorlds, fredEditor, fredGray, futureComposer, futurePlayer, glueMon, hippelCoSo, hivelyAHX, hivelyHVL, howieDavies, howieDavies, iffSmus, infogrames, inStereo1, inStereo2, ixalance, jankoMrsicFlogel, jasonBrooke, jeroenTel, jesperOlsen, jochenHippelST, jxs, klystrack, kris, krisHatlelid, layoutExporter, lme, majortom, maniacsOfNoise, markCooksey, markII, maximumEffect, maxTrax, mcmd, mdx, med_mmd0, med_mmd1, medley, mikeDavies, mmdc, monotone, multiMediaSound, musicAssembler, musicMaker, oktalyzer, organya, paulRobotham, paulShields, paulSummers, peterVerswyvelenPacker, pierreAdane, piyoPiyo, pmd, preTracker, proTrekkr, psa, pt41, pumaTracker, quartetPcm, quartetSt, richardJoseph, riffRaff, robHubbard, ronKlaren, scumm, seanConnolly, seanConran, sidmon1, sidMon2, silmarils, sonicArranger, sonicArrangerSas, soundControl, soundFactory, soundMaster, soundMon, soundPlayer, soundProgrammingLanguage, specialFX, speedySystem, steveBarrett, steveTurner, sunTronic, synthDream, synthesis, synthPack, synTracker, tfmMusicMaker, tfmx, tfmx7v, thomasHermann, timFollin, tme, tomyTracker, tonyWilliams, tronic, uade_vss, wallyBeben, zoundMonitor.
