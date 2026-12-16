# Help sidebar sections (2026-12-16)

How it works: the Help button (FormatDocsHelp.tsx) lists every doc of a format from public/data/format-docs/index.json (236 docs, 126 format ids). Multi-file manuals (Furnace, klystrack) looked sectioned only because each file was one sidebar row; single-file manuals (GoatTracker Ultra, 2002 lines, 1 row) had no sections. Root cause shared: the viewer had no heading detection. Fix: `docSections()` in src/lib/formatDocs/convert.ts finds markdown `#` headings and underlined (`---`/`===`) headings; the active doc's sections show nested in the sidebar and scroll the text.

Before: 0 of 236 docs had in-doc sections (only the file list). After the first pass: 96 of 236 had sections (section counts in the table below are from the second pass) (>= 2 headings detected). The other 140 are left plain: no underlined/markdown headings (AmigaGuide-derived, table-of-contents with dotted leaders, ALL-CAPS or indented headings, raw format specs, or too short). Not guessed, to avoid false headings. Column = headings found.

| format id | file | lines | sections |
|---|---|---|---|
| actionamics | actionamics/actionamics.md.txt | 102 | 10 |
| adplug | adplug/AdLib Visual Composer & Roland Synthesizer (.rol).txt | 90 | 0 |
| adplug | adplug/Reality AdLib Tracker (.rad).txt | 127 | 0 |
| adplug | adplug/d00.txt | 236 | 8 |
| adplug | adplug/hsc.txt | 124 | 7 |
| adplug | adplug/rad.txt | 195 | 0 |
| amComposer | amComposer/amComposer.md.txt | 52 | 8 |
| amf | amf/Advanced Module Format (.amf).txt | 162 | 10 |
| amosMusicBank | amosMusicBank/AMOS_Music_Bank_format.txt | 296 | 0 |
| ams | ams/Velvet Studio v2.2, Advanced Module System (.ams).txt | 557 | 0 |
| anders0land | anders0land/anders0land.md.txt | 55 | 8 |
| ansiMusic | ansiMusic/music_code.txt | 273 | 4 |
| ansiMusic | ansiMusic/tutor.txt | 127 | 0 |
| aProSys | aProSys/AProSys.doc.txt | 677 | 0 |
| aProSys | aProSys/Aprosys.readme.txt | 15 | 0 |
| artOfNoise | artOfNoise/Art Of Noise (.aon).txt | 233 | 2 |
| chuckBiscuits | chuckBiscuits/chuckBiscuits.md.txt | 48 | 8 |
| deltaMusic1 | deltaMusic1/DeltaMusic.doc.txt | 252 | 0 |
| deltaMusic2 | deltaMusic2/DeltaMusicII.doc.txt | 350 | 0 |
| digiBooster | digiBooster/DIGI Booster v1.6 (.digi).txt | 111 | 0 |
| digiBoosterPro | digiBoosterPro/DigiBoosterPro.txt | 233 | 0 |
| digiBoosterPro | digiBoosterPro/DigiBooster_E.guide.txt | 1414 | 23 |
| digitalMugician | digitalMugician/DigitalMugician-manual-1990-OCR.txt | 1712 | 4 |
| digitalSonixChrome | digitalSonixChrome/digitalSonixChrome.md.txt | 79 | 8 |
| digitalSymphony | digitalSymphony/digital_symphony.txt | 335 | 7 |
| dmf | dmf/X-Tracker, Delusion Digital Music Format v4 (.dmf).txt | 281 | 0 |
| dsm_dyn | dsm_dyn/Digital Audio Sound Interface Kit spec (.dsm)-v0.1.txt | 40 | 0 |
| dss | dss/DSS.Doc.txt | 58 | 0 |
| dtm_204 | dtm_204/digital-tracker-2.04.txt | 127 | 0 |
| dtm_pt | dtm_pt/digital-tracker.txt | 143 | 12 |
| earAche | earAche/EarAche.doc.txt | 252 | 2 |
| earAche | earAche/EarAcheTips.doc.txt | 292 | 0 |
| faceTheMusic | faceTheMusic/INHALT.txt | 82 | 0 |
| faceTheMusic | faceTheMusic/NEUHEITEN.txt | 263 | 4 |
| far | far/Farandole Composer (.far).txt | 464 | 0 |
| fcBsi | fcBsi/FutureComposerBSI.readme.txt | 52 | 0 |
| forgottenWorlds | forgottenWorlds/forgottenWorlds.md.txt | 56 | 8 |
| format669 | format669/Composer 669 (.669).txt | 58 | 0 |
| fredEditor | fredEditor/FredEditor.doc.txt | 173 | 8 |
| fredEditor | fredEditor/README.TXT | 56 | 0 |
| furnace | furnace/1-intro_README.md.txt | 38 | 6 |
| furnace | furnace/1-intro_concepts.md.txt | 40 | 5 |
| furnace | furnace/1-intro_faq.md.txt | 185 | 38 |
| furnace | furnace/1-intro_glossary.md.txt | 182 | 0 |
| furnace | furnace/1-intro_quickstart.md.txt | 227 | 11 |
| furnace | furnace/2-interface_README.md.txt | 56 | 5 |
| furnace | furnace/2-interface_components.md.txt | 100 | 7 |
| furnace | furnace/2-interface_effect-list-window.md.txt | 14 | 0 |
| furnace | furnace/2-interface_keyboard.md.txt | 275 | 0 |
| furnace | furnace/2-interface_menu-bar.md.txt | 160 | 6 |
| furnace | furnace/2-interface_order-list.md.txt | 32 | 0 |
| furnace | furnace/2-interface_play-edit-controls.md.txt | 44 | 6 |
| furnace | furnace/2-interface_song-info.md.txt | 13 | 0 |
| furnace | furnace/2-interface_speed.md.txt | 35 | 0 |
| furnace | furnace/2-interface_subsongs.md.txt | 10 | 0 |
| furnace | furnace/3-pattern_README.md.txt | 144 | 9 |
| furnace | furnace/3-pattern_effects.md.txt | 285 | 9 |
| furnace | furnace/4-instrument_README.md.txt | 249 | 10 |
| furnace | furnace/5-wave_README.md.txt | 102 | 6 |
| furnace | furnace/6-sample_README.md.txt | 183 | 5 |
| futureComposer | futureComposer/FutureComposer.doc.txt | 1133 | 18 |
| futureComposer | futureComposer/FutureComposer1.2-Superserions.txt | 664 | 15 |
| gameMusicCreator | gameMusicCreator/Formats.guide.txt | 5515 | 54 |
| gdm | gdm/General Digital Music (.gdm).txt | 393 | 0 |
| glueMon | glueMon/glueMon.md.txt | 59 | 8 |
| gmc | gmc/Formats.guide.txt | 5515 | 54 |
| goattracker | goattracker/GoatTracker-2.77-readme.txt | 2002 | 52 |
| graoumfTracker2_gt2 | graoumfTracker2_gt2/Graoumf Tracker (.gt2, .gtk).txt | 415 | 0 |
| graoumfTracker2_gt2 | graoumfTracker2_gt2/graoumf-effects.txt | 673 | 0 |
| graoumfTracker2_gt2 | graoumfTracker2_gt2/graoumf.txt | 430 | 0 |
| graoumfTracker2_gtk4 | graoumfTracker2_gtk4/Graoumf Tracker (.gt2, .gtk).txt | 415 | 0 |
| graoumfTracker2_gtk4 | graoumfTracker2_gtk4/graoumf-effects.txt | 673 | 0 |
| graoumfTracker2_gtk4 | graoumfTracker2_gtk4/graoumf.txt | 430 | 0 |
| graoumfTracker2_gtk5 | graoumfTracker2_gtk5/Graoumf Tracker (.gt2, .gtk).txt | 415 | 0 |
| graoumfTracker2_gtk5 | graoumfTracker2_gtk5/graoumf-effects.txt | 673 | 0 |
| graoumfTracker2_gtk5 | graoumfTracker2_gtk5/graoumf.txt | 430 | 0 |
| hippelCoSo | hippelCoSo/a004_hippelcoso.txt | 65 | 0 |
| hivelyAHX | hivelyAHX/Abyss' Highest eXperience (.ahx).txt | 239 | 0 |
| hivelyAHX | hivelyAHX/commandref.html.txt | 127 | 0 |
| hivelyAHX | hivelyAHX/getstarted.html.txt | 203 | 0 |
| hivelyAHX | hivelyAHX/index.html.txt | 35 | 0 |
| hivelyAHX | hivelyAHX/introduction.html.txt | 30 | 0 |
| hivelyAHX | hivelyAHX/keyref.html.txt | 214 | 0 |
| hivelyAHX | hivelyAHX/mixingnotes.html.txt | 125 | 3 |
| hivelyHVL | hivelyHVL/commandref.html.txt | 127 | 0 |
| hivelyHVL | hivelyHVL/getstarted.html.txt | 203 | 0 |
| hivelyHVL | hivelyHVL/index.html.txt | 35 | 0 |
| hivelyHVL | hivelyHVL/introduction.html.txt | 30 | 0 |
| hivelyHVL | hivelyHVL/keyref.html.txt | 214 | 0 |
| hivelyHVL | hivelyHVL/mixingnotes.html.txt | 125 | 3 |
| ice | ice/Soundtracker v2.6 & IceTracker (.st26).txt | 153 | 0 |
| iffSmus | iffSmus/SMUS_IFF_Simple_Musical_Score.html.txt | 795 | 0 |
| imf | imf/Imago Orpheus Music Editor v1.0 (.imf).txt | 275 | 7 |
| it | it/Impulse Tracker (.it).txt | 900 | 0 |
| jamCracker | jamCracker/JamCrackerPro.doc.txt | 326 | 9 |
| jasonPage | jasonPage/Jason Page (jpn., smp.).txt | 2254 | 2 |
| jochenHippelST | jochenHippelST/a003_hippel.txt | 107 | 0 |
| klystrack | klystrack/README.md.txt | 16 | 2 |
| klystrack | klystrack/wiki__Clipboard.md.txt | 7 | 0 |
| klystrack | klystrack/wiki__Commands.md.txt | 74 | 2 |
| klystrack | klystrack/wiki__Effects.md.txt | 35 | 7 |
| klystrack | klystrack/wiki__FAQ.md.txt | 19 | 5 |
| klystrack | klystrack/wiki__Features.md.txt | 15 | 0 |
| klystrack | klystrack/wiki__Home.md.txt | 7 | 0 |
| klystrack | klystrack/wiki__InstrumentEditor.md.txt | 166 | 26 |
| klystrack | klystrack/wiki__IntroductionToTrackers.md.txt | 53 | 10 |
| klystrack | klystrack/wiki__KeyboardShortcuts.md.txt | 84 | 2 |
| klystrack | klystrack/wiki__ModuleImport.md.txt | 26 | 4 |
| klystrack | klystrack/wiki__PatternEditor.md.txt | 90 | 7 |
| klystrack | klystrack/wiki__SequenceEditor.md.txt | 26 | 0 |
| klystrack | klystrack/wiki__Tutorials.md.txt | 5 | 0 |
| kris | kris/Formats.guide.txt | 5515 | 54 |
| markII | markII/MarkII_help.txt | 44 | 3 |
| mdl | mdl/Digitrakker v1.1 (.mdl).txt | 492 | 0 |
| med_mmd0 | med_mmd0/MED.doc.txt | 1345 | 6 |
| med_mmd0 | med_mmd0/History.txt | 127 | 0 |
| med_mmd0 | med_mmd0/ReadMe.txt | 92 | 0 |
| med_mmd0 | med_mmd0/MEDPlayer.doc.txt | 40 | 0 |
| med_mmd0 | med_mmd0/MEDPlayerLib.DOC.txt | 319 | 2 |
| med_mmd0 | med_mmd0/MODPlayer.DOC.txt | 231 | 0 |
| med_mmd1 | med_mmd1/MED.doc.txt | 1345 | 6 |
| med_mmd1 | med_mmd1/History.txt | 127 | 0 |
| med_mmd1 | med_mmd1/ReadMe.txt | 92 | 0 |
| med_mmd1 | med_mmd1/MEDPlayer.doc.txt | 40 | 0 |
| med_mmd1 | med_mmd1/MEDPlayerLib.DOC.txt | 319 | 2 |
| med_mmd1 | med_mmd1/MODPlayer.DOC.txt | 231 | 0 |
| medley | medley/MedleySoundEditor.doc.txt | 28 | 0 |
| medley | medley/xplay.readme.txt | 24 | 0 |
| medley | medley/atmos.readme.txt | 28 | 0 |
| medley | medley/birdfx.readme.txt | 59 | 0 |
| medley | medley/combat.readme.txt | 29 | 0 |
| medley | medley/imploder4.readme.txt | 20 | 0 |
| medley | medley/msplay.readme.txt | 72 | 0 |
| mfp | mfp/mfp-format.txt | 113 | 0 |
| mmdc | mmdc/mmdc.md.txt | 93 | 8 |
| mod | mod/Protracker (.mod).txt | 71 | 0 |
| mod | mod/Protracker effects (MODFIL12.TXT) (.mod).txt | 1918 | 0 |
| monotone | monotone/KEYLIST.TXT | 96 | 3 |
| monotone | monotone/MONOTONE.TXT | 846 | 0 |
| monotone | monotone/README.md.txt | 16 | 0 |
| mt2 | mt2/MadTracker v2.0 (.mt2).txt | 332 | 11 |
| mtm | mtm/MultiTracker (.mtm).txt | 90 | 0 |
| multiMediaSound | multiMediaSound/mms.doc.txt | 12 | 0 |
| musicLine | musicLine/MlineEng.guide.txt | 1645 | 0 |
| musicMaker | musicMaker/MusicMakerV8.doc.txt | 270 | 0 |
| nru | nru/Formats.guide.txt | 5515 | 54 |
| octamed_mmd0 | octamed_mmd0/MMD_FileFormat (.med).txt | 873 | 12 |
| octamed_mmd0 | octamed_mmd0/MMD_FileFormat_rev4 (.med).txt | 698 | 30 |
| octamed_mmd0 | octamed_mmd0/MMD_FileFormat_rev6 (.med).txt | 1034 | 12 |
| octamed_mmd0 | octamed_mmd0/mmd1_r1.txt | 712 | 30 |
| octamed_mmd0 | octamed_mmd0/mmd3_r6.txt | 1034 | 12 |
| octamed_mmd0 | octamed_mmd0/octamed4.00-effects.txt | 439 | 0 |
| octamed_mmd1 | octamed_mmd1/MMD_FileFormat (.med).txt | 873 | 12 |
| octamed_mmd1 | octamed_mmd1/MMD_FileFormat_rev4 (.med).txt | 698 | 30 |
| octamed_mmd1 | octamed_mmd1/MMD_FileFormat_rev6 (.med).txt | 1034 | 12 |
| octamed_mmd1 | octamed_mmd1/mmd1_r1.txt | 712 | 30 |
| octamed_mmd1 | octamed_mmd1/mmd3_r6.txt | 1034 | 12 |
| octamed_mmd1 | octamed_mmd1/octamed4.00-effects.txt | 439 | 0 |
| oktalyzer | oktalyzer/Oktalyzer (.okta).txt | 243 | 0 |
| organya | organya/Orgena.txt | 69 | 0 |
| organya | organya/Orgena.utf8.txt | 69 | 0 |
| organya | organya/README.md.txt | 74 | 12 |
| organya | organya/help.txt | 446 | 0 |
| organya | organya/help.utf8.txt | 446 | 0 |
| paulRobotham | paulRobotham/paulRobotham.md.txt | 88 | 8 |
| paulShields | paulShields/paulShields.md.txt | 85 | 8 |
| paulSummers | paulSummers/paulSummers.md.txt | 67 | 8 |
| piyoPiyo | piyoPiyo/piyoPiyo.md.txt | 50 | 8 |
| plm | plm/Disorder Tracker 2 (.plm).txt | 150 | 0 |
| preTracker | preTracker/PreTracker Help.txt | 402 | 26 |
| psm | psm/Protracker Studio 16 (.ps16).txt | 355 | 0 |
| psm | psm/Protracker Studio Module (.psm).txt | 374 | 3 |
| psm | psm/psm-format.txt | 124 | 3 |
| pt36 | pt36/Protracker 2.3A & miscellaneous info (.mod).txt | 633 | 2 |
| pt41 | pt41/PT41_FORMAT.md.txt | 537 | 34 |
| ptm | ptm/Polytracker v2.03 (.ptm).txt | 612 | 0 |
| pumaTracker | pumaTracker/PumaTracker.doc.txt | 254 | 0 |
| quadraComposer | quadraComposer/QuadraComposer.txt | 168 | 0 |
| quartet | quartet/Quartet ST.txt | 14 | 0 |
| richardJoseph | richardJoseph/Richard Joseph Player (.sng, .ins).txt | 496 | 14 |
| robHubbardST | robHubbardST/robHubbardST.md.txt | 67 | 9 |
| rtm | rtm/Real Tracker v1.12 (.rtm).txt | 201 | 7 |
| s3m | s3m/Scream Tracker v3.20 (.s3m).txt | 404 | 0 |
| s3m | s3m/Scream Tracker v3.20 effects (.s3m).txt | 341 | 0 |
| sawteeth | sawteeth/ReadMe.html.txt | 251 | 0 |
| sc68 | sc68/README.txt | 49 | 3 |
| sc68 | sc68/sc68-player.txt | 142 | 0 |
| sidfactory2 | sidfactory2/SIDFactoryII-user-manual.txt | 721 | 0 |
| sidmon1 | sidmon1/a002_sidmon1.txt | 133 | 0 |
| sidMon1 | sidMon1/SidMon.doc.txt | 13 | 0 |
| sidMon1 | sidMon1/Info-SIDMon.txt | 27 | 0 |
| sidMon1 | sidMon1/SIDMonFinal.doc.txt | 301 | 4 |
| sidMon1 | sidMon1/Info-SIDMonFinal.txt | 27 | 0 |
| sonicArranger | sonicArranger/SonicArrangerEng.doc.txt | 4827 | 6 |
| sonicArranger | sonicArranger/SonicArrangerGer.doc.txt | 2420 | 0 |
| sonicArranger | sonicArranger/ReadMe.txt | 18 | 0 |
| sonixMusicDriver | sonixMusicDriver/Sonix.doc.txt | 193 | 11 |
| soundFactory | soundFactory/Kurzinfo.doc.txt | 53 | 0 |
| soundFactory | soundFactory/snr.doc.txt | 8 | 0 |
| soundfx | soundfx/SoundFX v1.3 (.sfx).txt | 81 | 0 |
| soundMaster | soundMaster/soundMaster.md.txt | 98 | 11 |
| soundMon | soundMon/BPSoundMon.doc.txt | 299 | 0 |
| soundPlayer | soundPlayer/soundPlayer.md.txt | 71 | 9 |
| soundProgrammingLanguage | soundProgrammingLanguage/soundProgrammingLanguage.md.txt | 88 | 9 |
| specialFX | specialFX/specialFX.md.txt | 88 | 9 |
| speedySystem | speedySystem/speedySystem.md.txt | 81 | 9 |
| startrekkerAM | startrekkerAM/Startrekker (.mod).txt | 102 | 0 |
| steveBarrett | steveBarrett/steveBarrett.md.txt | 89 | 9 |
| stk | stk/Pro-Noise-Soundtracker module format (rev 4).txt | 390 | 0 |
| stk | stk/Ultimate Soundtracker (.mod).txt | 239 | 0 |
| stk | stk/Ultimate_Soundtracker-format.txt | 241 | 0 |
| stm | stm/Scream Tracker v1.0 (.stm).txt | 101 | 0 |
| stoneTracker | stoneTracker/StoneTracker_E.Guide.txt | 4496 | 12 |
| stx | stx/STMIK v1.1 (.stx).txt | 81 | 0 |
| sunTronic | sunTronic/sunTronic.md.txt | 87 | 9 |
| symphoniePro | symphoniePro/Symphonie.guide.txt | 1801 | 18 |
| synthesis | synthesis/SynthesisEng.doc.txt | 1147 | 0 |
| synthesis | synthesis/SynthesisGer.doc.txt | 1153 | 0 |
| synthesis | synthesis/SynthesisTips.txt | 18 | 0 |
| synTracker | synTracker/Syntracker.doc.txt | 45 | 0 |
| tcbTracker | tcbTracker/tcb_tracker_1.0_manual_1990.txt | 1174 | 5 |
| tfmx | tfmx/readme.txt | 20 | 0 |
| tfmx | tfmx/The Final Musicsystem eXtended Professional v2.0 (.mdat, .smpl).txt | 434 | 10 |
| tfmx7v | tfmx7v/tfmx7v.md.txt | 100 | 9 |
| thomasHermann | thomasHermann/thomasHermann.md.txt | 84 | 9 |
| timFollin | timFollin/timFollin.md.txt | 91 | 9 |
| tme | tme/tme.md.txt | 75 | 9 |
| tomyTracker | tomyTracker/tomyTracker.md.txt | 100 | 9 |
| tronic | tronic/tronic.md.txt | 95 | 9 |
| uade_vss | uade_vss/uade_vss.md.txt | 58 | 9 |
| ult | ult/Ultratracker v1.4-6 (.ult).txt | 191 | 0 |
| unic | unic/Formats.guide.txt | 5515 | 54 |
| xm | xm/FT2 effects list.txt | 53 | 0 |
| xm | xm/FastTracker 2 v2.04 (.xm).txt | 269 | 5 |
| xm | xm/FastTracker2-2.08-manual.txt | 1041 | 51 |
| zoundMonitor | zoundMonitor/INFORMATION-FILE.txt | 65 | 0 |

## Second pass: irregular styles (HELP-SECTIONS-IRREGULAR)

docSections() now falls back, only when markdown/underlined detection finds fewer than 2 headings, to: dotted-leader TOC (headings are later lines repeating a TOC title), numbered headings ("3.2 Effects", "Chapter 4") alone between blank lines, ALL-CAPS lines alone between blank lines (needs 3). AmigaGuide `@node` lines do not survive in the texts (0 hits in the three guides), so no detector. Result: 109 of 236 sectioned (was 96); 127 still plain. The 96 already-sectioned docs are untouched (regular detection runs first).

Still plain, and why: mixed-case headings with no rule or number (sidfactory2, synthesis, musicLine, monotone, s3m/it/ptm format specs, aProSys), effect lists where the "heading" is "NAME 00" (octamed effects), one-screen readmes under 100 lines, tab tables. A rule for these would also match table rows or sentences.

Rejected after a first try (false headings): numbered steps in deltaMusic2 ("2.  Then you write..."), tab-separated command tables (hively commandref, sawteeth), two lone capitals in dmf/AHX code blocks. Fixed by: single-space separator, at most 7 words, and 3 capitals minimum.

Spot check of 13 newly sectioned docs (titles read from the output, 6 in context): amf, ansiMusic/music_code, jamCracker, sidMon1/SIDMonFinal, sonicArranger Eng, tcbTracker, sc68 README, xm manual, hively mixingnotes, digitalMugician: all real headings. digitalMugician carries page-number prefixes ("7 INTRODUCTION") and only 4 of its chapters; faceTheMusic/NEUHEITEN starts at "2." (heading 1 is not blank-padded). stoneTracker: "FULLY BUGGED SOFTWARE" is a banner, not a heading (1 false of 12); the rest are command glossary entries (ACTIVATE, LOCK INTERFACE...), valid but flat.

