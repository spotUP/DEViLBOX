# Format user-docs inventory (step 1)

Source: /Users/spot/Downloads/Amiga_Roots_Music_Tools_Beta_2/Amiga_Roots_Music_Tools_Beta_2.hdf (RDB, two PFS3 partitions DH0/DH1, read-only via amifuse HandlerBridge; xdftool/7z cannot read PFS3).
Extracted copies: /private/tmp/claude-501/s/530334445417/scratchpad/format-docs/raw/ (scratchpad, may be cleared on reboot; re-extract with scratchpad/format-docs/ext.py). 63 files, sizes verified against the image.
Image paths below are on DH1 except /S/* (DH0). Only Tools/PicCon/PicCon.guide is AmigaGuide; all others plain text. Registry: src/lib/formats/EditableFormatRegistry.builtins.ts (189 registerEditableFormat entries).

## Formats with docs

| editor id | image path | extracted path | type | bytes | encoding | note |
|---|---|---|---|---|---|---|
| tfmx | /Trackers/TFMX16-7V/readme.txt | raw/Trackers/TFMX16-7V/readme.txt | plain text | 712 | ASCII |  |
| synTracker | /Trackers/Syntracker/Syntracker.doc | raw/Trackers/Syntracker/Syntracker.doc | plain text | 1187 | ASCII |  |
| multiMediaSound | /Trackers/MultimediaSound/mms.doc | raw/Trackers/MultimediaSound/mms.doc | plain text | 293 | ASCII |  |
| aProSys | /Trackers/AProSys/AProSys.doc | raw/Trackers/AProSys/AProSys.doc | plain text | 21144 | ASCII |  |
| aProSys | /Trackers/Aprosys.readme | raw/Trackers/_root/Aprosys.readme | plain text | 570 | ISO-8859-1 |  |
| deltaMusic1 | /Trackers/DeltaMusic/DeltaMusic.doc | raw/Trackers/DeltaMusic/DeltaMusic.doc | plain text | 9417 | ASCII |  |
| deltaMusic2 | /Trackers/DeltaMusicII/DeltaMusicII.doc | raw/Trackers/DeltaMusicII/DeltaMusicII.doc | plain text | 10006 | ASCII |  |
| dss | /Trackers/DigitalSoundStudio/DSS.Doc | raw/Trackers/DigitalSoundStudio/DSS.Doc | plain text | 2156 | ISO-8859-1 |  |
| earAche | /Trackers/EarAche/EarAche.doc | raw/Trackers/EarAche/EarAche.doc | plain text | 10325 | ASCII |  |
| earAche | /Trackers/EarAche/EarAcheTips.doc | raw/Trackers/EarAche/EarAcheTips.doc | plain text | 11721 | ASCII |  |
| faceTheMusic | /Trackers/FaceTheMusic/INHALT | raw/Trackers/FaceTheMusic/INHALT | plain text | 2387 | ISO-8859-1, German |  |
| faceTheMusic | /Trackers/FaceTheMusic/NEUHEITEN | raw/Trackers/FaceTheMusic/NEUHEITEN | plain text | 11108 | ISO-8859-1, German |  |
| fredEditor | /Trackers/FredEditor/FredEditor.doc | raw/Trackers/FredEditor/FredEditor.doc | plain text | 5171 | ISO-8859-1 | README.TXT lives under /Replayers |
| fredEditor | /Replayers/FredEditor/README.TXT | raw/Replayers/FredEditor/README.TXT | plain text | 1537 | ASCII |  |
| futureComposer | /Trackers/FutureComposer/FutureComposer.doc | raw/Trackers/FutureComposer/FutureComposer.doc | plain text | 40729 | ISO-8859-1 |  |
| jamCracker | /Trackers/JamCrackerPro/JamCrackerPro.doc | raw/Trackers/JamCrackerPro/JamCrackerPro.doc | plain text | 16341 | ASCII |  |
| markII | /Replayers/DeliPlayers/MarkII_help.txt | raw/Replayers/DeliPlayers/MarkII_help.txt | plain text | 511 | ISO-8859-1 | probable (detect/sys notes for Mark I/II players, not a user manual) |
| med_mmd0 | /Trackers/MED/MED.doc | raw/Trackers/MED/MED.doc | plain text | 61635 | ISO-8859-1 |  |
| med_mmd0 | /Trackers/MED/History | raw/Trackers/MED/History | plain text | 6234 | ASCII |  |
| med_mmd0 | /Trackers/MED/ReadMe | raw/Trackers/MED/ReadMe | plain text | 4223 | ISO-8859-1 |  |
| med_mmd0 | /Trackers/MED/MEDPlayer/MEDPlayer.doc | raw/Trackers/MED/MEDPlayer__MEDPlayer.doc | plain text | 1759 | ASCII |  |
| med_mmd0 | /Replayers/MED/MEDPlayerLibrary/MEDPlayerLib.DOC | raw/Replayers/MED/MEDPlayerLibrary__MEDPlayerLib.DOC | plain text | 9728 | ASCII |  |
| med_mmd0 | /Replayers/MED/MODPlayer/MODPlayer.DOC | raw/Replayers/MED/MODPlayer__MODPlayer.DOC | plain text | 7763 | ASCII |  |
| med_mmd1 | /Trackers/MED/MED.doc | raw/Trackers/MED/MED.doc | plain text | 61635 | ISO-8859-1 |  |
| med_mmd1 | /Trackers/MED/History | raw/Trackers/MED/History | plain text | 6234 | ASCII |  |
| med_mmd1 | /Trackers/MED/ReadMe | raw/Trackers/MED/ReadMe | plain text | 4223 | ISO-8859-1 |  |
| med_mmd1 | /Trackers/MED/MEDPlayer/MEDPlayer.doc | raw/Trackers/MED/MEDPlayer__MEDPlayer.doc | plain text | 1759 | ASCII |  |
| med_mmd1 | /Replayers/MED/MEDPlayerLibrary/MEDPlayerLib.DOC | raw/Replayers/MED/MEDPlayerLibrary__MEDPlayerLib.DOC | plain text | 9728 | ASCII |  |
| med_mmd1 | /Replayers/MED/MODPlayer/MODPlayer.DOC | raw/Replayers/MED/MODPlayer__MODPlayer.DOC | plain text | 7763 | ASCII |  |
| medley | /Trackers/MedleySoundEditor/MedleySoundEditor.doc | raw/Trackers/MedleySoundEditor/MedleySoundEditor.doc | plain text | 893 | ASCII | MSPlay readmes are replayer-tool notes |
| medley | /Replayers/MedleySoundEditor/xplay.readme | raw/Replayers/MedleySoundEditor/xplay.readme | plain text | 630 | ASCII |  |
| medley | /Trackers/MedleySoundEditor/MSPlay/atmos.readme | raw/Trackers/MedleySoundEditor/MSPlay__atmos.readme | plain text | 529 | ASCII |  |
| medley | /Trackers/MedleySoundEditor/MSPlay/birdfx.readme | raw/Trackers/MedleySoundEditor/MSPlay__birdfx.readme | plain text | 1385 | ASCII |  |
| medley | /Trackers/MedleySoundEditor/MSPlay/combat.readme | raw/Trackers/MedleySoundEditor/MSPlay__combat.readme | plain text | 558 | ASCII |  |
| medley | /Trackers/MedleySoundEditor/MSPlay/imploder4.readme | raw/Trackers/MedleySoundEditor/MSPlay__imploder4.readme | plain text | 262 | ASCII |  |
| medley | /Trackers/MedleySoundEditor/MSPlay/msplay.readme | raw/Trackers/MedleySoundEditor/MSPlay__msplay.readme | plain text | 2084 | ASCII |  |
| pumaTracker | /Trackers/PumaTracker/PumaTracker.doc | raw/Trackers/PumaTracker/PumaTracker.doc | plain text | 9382 | ISO-8859-1 |  |
| sidMon1 | /Trackers/MasterOfNoise/SidMon.doc | raw/Trackers/MasterOfNoise/SidMon.doc | plain text | 405 | ASCII | SidMon.doc (v2.1 manual, folder MasterOfNoise) and SIDMonFinal.doc: which registry id each belongs to is unverified; sidMon2 has no doc of its own |
| sidMon1 | /S/Info-SIDMon.txt | raw/S/_root/Info-SIDMon.txt | plain text | 1175 | ISO-8859-1 |  |
| sidMon1 | /Trackers/SidMonFinal/SIDMonFinal.doc | raw/Trackers/SidMonFinal/SIDMonFinal.doc | plain text | 14933 | ASCII |  |
| sidMon1 | /S/Info-SIDMonFinal.txt | raw/S/_root/Info-SIDMonFinal.txt | plain text | 1177 | ISO-8859-1 |  |
| sonicArranger | /Trackers/SonicArranger/Manual/SonicArrangerEng.doc | raw/Trackers/SonicArranger/Manual__SonicArrangerEng.doc | plain text | 78781 | ISO-8859-1 (bytes also valid UTF-8; unverified) |  |
| sonicArranger | /Trackers/SonicArranger/Manual/SonicArrangerGer.doc | raw/Trackers/SonicArranger/Manual__SonicArrangerGer.doc | plain text | 91300 | ISO-8859-1, German |  |
| sonicArranger | /Trackers/SonicArranger/Songs/ReadMe | raw/Trackers/SonicArranger/Songs__ReadMe | plain text | 662 | ISO-8859-1 |  |
| sonixMusicDriver | /Trackers/AegisSonix/Sonix.doc | raw/Trackers/AegisSonix/Sonix.doc | plain text | 8214 | ISO-8859-1 | probable (Aegis Sonix tracker); sonixMusicDriverTiny shares it |
| soundFactory | /Replayers/SoundFactory/Kurzinfo.doc | raw/Replayers/SoundFactory/Kurzinfo.doc | plain text | 2355 | ISO-8859-1, German | /Replayers folder; short German info |
| soundFactory | /Replayers/SoundFactory/snr.doc | raw/Replayers/SoundFactory/snr.doc | plain text | 109 | ASCII |  |
| soundMon | /Trackers/BPSoundMon/BPSoundMon.doc | raw/Trackers/BPSoundMon/BPSoundMon.doc | plain text | 13546 | ISO-8859-1 |  |
| musicMaker | /Trackers/MusicMakerV8/MusicMakerV8.doc | raw/Trackers/MusicMakerV8/MusicMakerV8.doc | plain text | 12682 | ISO-8859-1 |  |
| synthesis | /Trackers/Synthesis/SynthesisEng.doc | raw/Trackers/Synthesis/SynthesisEng.doc | plain text | 44150 | ISO-8859-1 (bytes also valid UTF-8; unverified) |  |
| synthesis | /Trackers/Synthesis/SynthesisGer.doc | raw/Trackers/Synthesis/SynthesisGer.doc | plain text | 57761 | ISO-8859-1, German |  |
| synthesis | /Trackers/Synthesis/SynthesisTips.txt | raw/Trackers/Synthesis/SynthesisTips.txt | plain text | 584 | ASCII |  |
| zoundMonitor | /Replayers/ZoundMon/INFORMATION-FILE | raw/Replayers/ZoundMon/INFORMATION-FILE | plain text | 2062 | ASCII | /Replayers folder |
| fcBsi | /Trackers/FutureComposerBSI/FutureComposerBSI.doc | raw/Trackers/FutureComposerBSI/FutureComposerBSI.doc | plain text | 55 | ASCII | FutureComposerBSI.doc is a 55-byte pointer |
| fcBsi | /Trackers/FutureComposerBSI/FutureComposerBSI.readme | raw/Trackers/FutureComposerBSI/FutureComposerBSI.readme | plain text | 2599 | ASCII |  |

## Docs in image not mapped to a registry editor

| image path | extracted path | type | bytes | encoding | what |
|---|---|---|---|---|---|
| /Replayers/Players.txt | raw/Replayers/_root/Players.txt | plain text | 3222 | ASCII | list of all known Amiga players |
| /S/Info-BugMon.txt | raw/S/_root/Info-BugMon.txt | plain text | 1175 | ISO-8859-1 | BugMon info (no registry id) |
| /Tools/PicCon/PicCon.guide | raw/Tools/PicCon/PicCon.guide | AmigaGuide | 91455 | ISO-8859-1 | tool doc (not a format editor) |
| /Tools/PowerPacker/Bonus/RemapInfo/RemapInfo.doc | raw/Tools/PowerPacker/Bonus__RemapInfo__RemapInfo.doc | plain text | 4732 | ISO-8859-1 | tool doc (not a format editor) |
| /Tools/PowerPacker/Libraries/PPLib/README | raw/Tools/PowerPacker/Libraries__PPLib__README | plain text | 7490 | ISO-8859-1 | tool doc (not a format editor) |
| /Tools/PowerPacker/Libraries/README | raw/Tools/PowerPacker/Libraries__README | plain text | 377 | ASCII | tool doc (not a format editor) |
| /Tools/PowerPacker/Libraries/ReqTools/README | raw/Tools/PowerPacker/Libraries__ReqTools__README | plain text | 13263 | ISO-8859-1 | tool doc (not a format editor) |
| /Tools/StoneCracker/docs/stc.doc | raw/Tools/StoneCracker/docs__stc.doc | plain text | 29555 | ISO-8859-1 | tool doc (not a format editor) |
| /Tools/StoneCracker/docs/stcautodocs.doc | raw/Tools/StoneCracker/docs__stcautodocs.doc | plain text | 29455 | ISO-8859-1 | tool doc (not a format editor) |
| /Tools/StoneCracker/howtoinstall.readme | raw/Tools/StoneCracker/howtoinstall.readme | plain text | 552 | ASCII | tool doc (not a format editor) |
| /Tools/StoneCracker/stcnew.readme | raw/Tools/StoneCracker/stcnew.readme | plain text | 1241 | ISO-8859-1 | tool doc (not a format editor) |
| /Trackers/AudioSculpture/AudioSculpture.doc | raw/Trackers/AudioSculpture/AudioSculpture.doc | plain text | 5856 | ASCII | Audio Sculpture manual (no registry id) |
| /Trackers/BugMon/BugMon.doc | raw/Trackers/BugMon/BugMon.doc | plain text | 644 | ASCII | BugMon (no registry id) |
| /Trackers/README | raw/Trackers/_root/README | plain text | 10082 | ISO-8859-1 | index of all included trackers, general |

## Deliberately not extracted

- Trackers: ~22 launcher blurbs (<Tool>.txt, 100-500 bytes), .bat launchers, SonicArranger/Manual/*.Iff (IFF images of manual pages: Keyboard, Help&About, DiskReq&Optimizer, SynthEd, Sequencer, PatternEd), .doc.bat files.
- /Replayers/!eagleplayers/*: 767 boilerplate EaglePlayer readmes.
- System: /C/SnoopDos.doc, /C/Install, /S/help.guide, /S/ascii*.txt, /S/mon.txt, /S/puma.txt, /S/info.txt; /Libs/xfd, /Libs/XAD, /Devs, /Fonts, .info icons.
- /Modules/*: module collections only (TFMX/Rudolf Stember and TFMX/Chris Huelsbeck hit the 256-entry listing cap; irrelevant).

## Formats with NO doc in image (161 of 189 registry editors)

actionamics, jxs (JayTrax), pt41 (ProTracker 4), davidHanney (David Hanney), ems (EMS), fashionTracker (Fashion Tracker), emsv6 (EMS v6), jankoMrsicFlogel (Janko Mrsic-Flogel), specialFX (Special FX), steveBarrett (Steve Barrett), robHubbardST (Rob Hubbard ST), richardJoseph (Richard Joseph), jesperOlsen (Jesper Olsen), wallyBeben (Wally Beben), tomyTracker (Tomy Tracker), glueMon (GlueMon), tme (The Musical Enlightenment), coreDesign (Core Design), anders0land (Anders 0land), soundPlayer (Sound Player), mcmd (MCMD), organya (Organya), piyoPiyo (PiyoPiyo), kdm (Ken Silverman KDM), monotone (MONOTONE), ansiMusic (ANSI Music), activisionPro (Activision Pro), adplug (AdPlug), amf, psa (Professional Sound Artists), thomasHermann (Thomas Hermann), amosMusicBank (AMOS Music Bank), ams, artOfNoise (Art of Noise), artAndMagic (Art and Magic), amComposer (AM-Composer), dirkBialluch (Dirk Bialluch), benDaglish (Ben Daglish), c67, chuckBiscuits (Chuck Biscuits), composer667 (Composer 667), format669 (Composer 669), tonyWilliams (Tony Williams), davidWhittaker (David Whittaker), digiBooster (DigiBooster), digiBoosterPro (DigiBooster Pro), digitalMugician (Digital Mugician), digitalSymphony (Digital Symphony), digitalSonixChrome (Digital Sonix Chrome), dmf, dsm_dyn, dtm_204, dtm_pt, etx (EasyTrax), far (Farandole Composer), futurePlayer (Future Player), gameMusicCreator (Game Music Creator), gdm, gmc (Game Music Creator), graoumfTracker2_gt2 (Graoumf Tracker 2), graoumfTracker2_gtk4 (Graoumf Tracker 2), graoumfTracker2_gtk5 (Graoumf Tracker 2), hippelCoSo (Hippel-CoSo), stoneTracker (StoneTracker), daveLowe (Dave Lowe), speedySystem, jeroenTel (Jeroen Tel), jochenHippelST (Jochen Hippel ST), hivelyAHX (HivelyTracker), hivelyHVL (HivelyTracker), ice (IceTracker), iffSmus, imf, ims (Image's Music System), inStereo1 (InStereo! 1), inStereo2 (InStereo! 2), it (IT), karlMorton, klystrack (Klystrack), kris (KRIS / ChipTracker), mdl, mfp (Magnetic Fields Packer), ashleyHogg (Ashley Hogg), krisHatlelid (Kris Hatlelid), mikeDavies (Mike Davies), mod (MOD), mt2, mtm (MultiTracker), musicAssembler (Music Assembler), musicLine (MusicLine Editor), nru, oktalyzer (Oktalyzer), paulRobotham (Paul Robotham), mmdc (MMDC), markCooksey (Mark Cooksey), jasonPage (Jason Page), paulShields (Paul Shields), maniacsOfNoise (Maniacs of Noise), paulSummers (Paul Summers), quartet (Quartet PSG), plm (Disorder Tracker 2), preTracker (PreTracker), psm, pt36 (ProTracker 3.6), ptm (PolyTracker), quadraComposer (Quadra Composer), robHubbard (Rob Hubbard), ronKlaren (Ron Klaren), rtm, s3m (S3M), sawteeth (Sawteeth), scumm (SCUMM), seanConnolly (Sean Connolly), seanConran (Sean Conran), benDaglishSID (Ben Daglish SID), jasonBrooke (Jason Brooke), sidmon1, sidMon2 (SidMon II), sonicArrangerSas (Sonic Arranger SAS), sonixMusicDriverTiny, soundControl (Sound Control), soundFactoryStub, soundfx (Sound-FX), soundMaster (Sound Master), startrekkerAM, steveTurner, stk, stm (Scream Tracker 2), stp, stx (Scream Tracker Music Interface Kit), sunTronic (SunTronic), symphoniePro (Symphonie Pro), synthDream (SynthDream), soundProgrammingLanguage (Sound Programming Language), uade_vss (Voodoo Supreme), timFollin (Tim Follin), beathoven (Beathoven Synthesizer), midiLoriciel (MIDI Loriciel), howieDavies (Howie Davies), riffRaff (Riff Raff), dynamicSynthesizer (Dynamic Synthesizer), tcbTracker (TCB Tracker), tfmx (TFMX), ult, unic, xm (XM), xmf (XMF), majortom (Major Tom), customMade (Custom Made), infogrames (Infogrames), forgottenWorlds (Forgotten Worlds), lme (Leggless Music Editor), silmarils (Silmarils), pierreAdane (Pierre Adane Packer), synthPack (SynthPack), maximumEffect (Maximum Effect), desire (Desire), peterVerswyvelenPacker (Peter Verswyvelen Packer), dariusZendeh (Darius Zendeh), tronic (Tronic), fredGray (Fred Gray)
