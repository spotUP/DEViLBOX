// src/lib/formats/EditableFormatRegistry.builtins.ts
/**
 * Built-in editable-format descriptors — imported for side effect at app and
 * test startup (mirrors src/engine/registry/builtin/index.ts). AUTO-GENERATED
 * shape: one registerEditableFormat call per formatId, merging the pattern-codec
 * registrations (src/engine/uade/encoders/*), the native exporters
 * (src/lib/export/*), and synth-voice links (SynthRegistry). Labels are the
 * exact FormatRegistry strings; an empty label means the descriptor is inert for
 * capability derivation (router still dispatches on formatId) — used where the
 * format's export/edit capability is intentionally not surfaced yet, preserving
 * historical FormatCapabilities behavior.
 */

import { registerEditableFormat, setFormatEditor, setFormatInstruments, setFormatUi } from './EditableFormatRegistry';
import type { SynthType } from '@typedefs/instrument';

registerEditableFormat({ formatId: "actionamics", label: "", newSong: { template: "templates/actionamics.ast", name: "Actionamics" }, patternCodec: { kind: "variable" }, exporter: { module: "ActionamicsExporter", fn: "exportActionamics", byLayout: true } });
registerEditableFormat({ formatId: "jxs", label: "JayTrax", patternCodec: { kind: "fixed" }, exporter: { module: "JxsExporter", fn: "exportJxs", byLayout: true } });
registerEditableFormat({ formatId: "pt41", label: "ProTracker 4", patternCodec: { kind: "fixed" }, exporter: { module: "ProTracker4Exporter", fn: "exportProTracker4", byLayout: true } });
registerEditableFormat({ formatId: "davidHanney", label: "David Hanney", patternCodec: { kind: "fixed" }, exporter: { module: "DavidHanneyExporter", fn: "exportDavidHanney", byLayout: true } });
registerEditableFormat({ formatId: "ems", label: "EMS", patternCodec: { kind: "fixed" }, exporter: { module: "EmsExporter", fn: "exportEms", byLayout: true } });
registerEditableFormat({ formatId: "fashionTracker", label: "Fashion Tracker", patternCodec: { kind: "fixed" }, exporter: { module: "FashionTrackerExporter", fn: "exportFashionTracker", byLayout: true } });
registerEditableFormat({ formatId: "emsv6", label: "EMS v6", patternCodec: { kind: "variable" }, exporter: { module: "EmsV6Exporter", fn: "exportEmsV6", byLayout: true } });
registerEditableFormat({ formatId: "jankoMrsicFlogel", label: "Janko Mrsic-Flogel", patternCodec: { kind: "variable" }, exporter: { module: "JankoMrsicFlogelExporter", fn: "exportJankoMrsicFlogel", byLayout: true } });
registerEditableFormat({ formatId: "specialFX", label: "Special FX", patternCodec: { kind: "variable" }, exporter: { module: "SpecialFXExporter", fn: "exportSpecialFX", byLayout: true } });
registerEditableFormat({ formatId: "steveBarrett", label: "Steve Barrett", patternCodec: { kind: "variable" }, exporter: { module: "SteveBarrettExporter", fn: "exportSteveBarrett", byLayout: true } });
registerEditableFormat({ formatId: "robHubbardST", label: "Rob Hubbard ST", patternCodec: { kind: "variable" }, exporter: { module: "RobHubbardSTExporter", fn: "exportRobHubbardST", byLayout: true } });
registerEditableFormat({ formatId: "richardJoseph", label: "Richard Joseph", patternCodec: { kind: "fixed" }, exporter: { module: "RichardJosephExporter", fn: "exportRichardJoseph", byLayout: true } });
registerEditableFormat({ formatId: "tfmx7v", label: "Jochen Hippel 7V", patternCodec: { kind: "fixed" }, exporter: { module: "Tfmx7vExporter", fn: "exportTfmx7v", byLayout: true } });
registerEditableFormat({ formatId: "jesperOlsen", label: "Jesper Olsen", patternCodec: { kind: "fixed" }, exporter: { module: "JesperOlsenExporter", fn: "exportJesperOlsen", byLayout: true } });
registerEditableFormat({ formatId: "wallyBeben", label: "Wally Beben", patternCodec: { kind: "fixed" }, exporter: { module: "WallyBebenExporter", fn: "exportWallyBeben", byLayout: true } });
registerEditableFormat({ formatId: "synTracker", label: "SynTracker", patternCodec: { kind: "fixed" }, exporter: { module: "SynTrackerExporter", fn: "exportSynTrackerFile", ext: "synmod" } });
registerEditableFormat({ formatId: "tomyTracker", label: "Tomy Tracker", patternCodec: { kind: "fixed" }, exporter: { module: "TomyTrackerExporter", fn: "exportTomyTracker", ext: "sg", byLayout: true } });
registerEditableFormat({ formatId: "glueMon", label: "GlueMon", patternCodec: { kind: "fixed" }, exporter: { module: "GlueMonExporter", fn: "exportGlueMon", ext: "glue", byLayout: true } });
registerEditableFormat({ formatId: "multiMediaSound", label: "MultiMedia Sound", patternCodec: { kind: "fixed" }, exporter: { module: "MultiMediaSoundExporter", fn: "exportMultiMediaSound", byLayout: true } });
registerEditableFormat({ formatId: "tme", label: "The Musical Enlightenment", patternCodec: { kind: "fixed" }, exporter: { module: "TMEExporter", fn: "exportTME", byLayout: true } });
registerEditableFormat({ formatId: "coreDesign", label: "Core Design", patternCodec: { kind: "fixed" }, exporter: { module: "CoreDesignExporter", fn: "exportCoreDesign", byLayout: true } });
registerEditableFormat({ formatId: "anders0land", label: "Anders 0land", patternCodec: { kind: "fixed" }, exporter: { module: "Anders0landExporter", fn: "exportAnders0land", byLayout: true } });
registerEditableFormat({ formatId: "soundPlayer", label: "Sound Player", patternCodec: { kind: "fixed" }, exporter: { module: "SoundPlayerExporter", fn: "exportSoundPlayer", byLayout: true } });
registerEditableFormat({ formatId: "mcmd", label: "MCMD", patternCodec: { kind: "fixed" }, exporter: { module: "McmdExporter", fn: "exportMcmd", byLayout: true } });
registerEditableFormat({ formatId: "organya", label: "Organya", patternCodec: { kind: "fixed" }, exporter: { module: "OrganyaExporter", fn: "exportOrganya", byLayout: true } });
registerEditableFormat({ formatId: "mdx", label: "MDX", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "pmd", label: "PMD", patternCodec: { kind: "variable" }, exporter: { module: "PMDExporter", fn: "exportPmd", byLayout: true } });
registerEditableFormat({ formatId: "piyoPiyo", label: "PiyoPiyo", patternCodec: { kind: "fixed" }, exporter: { module: "PiyoPiyoExporter", fn: "exportPiyoPiyo", byLayout: true } });
registerEditableFormat({ formatId: "kdm", label: "Ken Silverman KDM", patternCodec: { kind: "fixed" }, exporter: { module: "KdmExporter", fn: "exportKdm", byLayout: true } });
registerEditableFormat({ formatId: "monotone", label: "MONOTONE", newSong: { template: "templates/monotone.mon" }, patternCodec: { kind: "fixed" }, exporter: { module: "MonotoneExporter", fn: "exportMonotone", byLayout: true } });
registerEditableFormat({ formatId: "ansiMusic", label: "ANSI Music", newSong: { template: "templates/ansimusic.ans" }, patternCodec: { kind: "fixed" }, exporter: { module: "AnsiMusicExporter", fn: "exportAnsiMusic" } });
registerEditableFormat({ formatId: "activisionPro", label: "Activision Pro", newSong: { template: "templates/activisionPro.avp" }, patternCodec: { kind: "fixed" }, exporter: { module: "ActivisionProExporter", fn: "exportActivisionPro", byLayout: true } });
registerEditableFormat({ formatId: "adplug", label: "AdPlug", newSong: { template: "templates/adplug.rad" }, exporter: { module: "AdPlugExporter", fn: "exportAdPlug" } });
registerEditableFormat({ formatId: "creativeMusicFile", label: "Creative Music File", patternCodec: { kind: "fixed" }, exporter: { module: "CmfExporter", fn: "exportCmf", byLayout: true } });
registerEditableFormat({ formatId: "lucasArtsAdLib", label: "LucasArts AdLib", patternCodec: { kind: "fixed" }, exporter: { module: "CmfExporter", fn: "exportLucasArts", byLayout: true } });
registerEditableFormat({ formatId: "sierraAdLib", label: "Sierra AdLib", patternCodec: { kind: "fixed" }, exporter: { module: "CmfExporter", fn: "exportSierra", byLayout: true } });
registerEditableFormat({ formatId: "kenSilverman", label: "Ken's AdLib Music", patternCodec: { kind: "fixed" }, exporter: { module: "CmfExporter", fn: "exportKsm", byLayout: true } });
registerEditableFormat({ formatId: "bobsAdLib", label: "Bob's Adlib Music", patternCodec: { kind: "fixed" }, exporter: { module: "CmfExporter", fn: "exportBam", byLayout: true } });
registerEditableFormat({ formatId: "hscTracker", label: "HSC-Tracker", patternCodec: { kind: "fixed" }, exporter: { module: "CmfExporter", fn: "exportHsc", byLayout: true } });
registerEditableFormat({ formatId: "visualComposer", label: "Visual Composer", patternCodec: { kind: "fixed" }, exporter: { module: "CmfExporter", fn: "exportRol", byLayout: true } });
registerEditableFormat({ formatId: "amusic", label: "AMUSIC", patternCodec: { kind: "fixed" }, exporter: { module: "CmfExporter", fn: "exportAdPlugModule", byLayout: true } });
registerEditableFormat({ formatId: "surpriseAdlib", label: "Surprise! Adlib Tracker", patternCodec: { kind: "fixed" }, exporter: { module: "CmfExporter", fn: "exportAdPlugModule", byLayout: true } });
registerEditableFormat({ formatId: "masterTracker", label: "Master Tracker", patternCodec: { kind: "fixed" }, exporter: { module: "CmfExporter", fn: "exportAdPlugModule", byLayout: true } });
registerEditableFormat({ formatId: "mlatAdlib", label: "Mlat Adlib Tracker", patternCodec: { kind: "fixed" }, exporter: { module: "CmfExporter", fn: "exportAdPlugModule", byLayout: true } });
registerEditableFormat({ formatId: "digitalFm", label: "Digital-FM", patternCodec: { kind: "fixed" }, exporter: { module: "CmfExporter", fn: "exportAdPlugModule", byLayout: true } });
registerEditableFormat({ formatId: "edlib", label: "EdLib", patternCodec: { kind: "fixed" }, exporter: { module: "CmfExporter", fn: "exportAdPlugModule", byLayout: true } });
registerEditableFormat({ formatId: "loudness", label: "LOUDNESS Sound System", patternCodec: { kind: "fixed" }, exporter: { module: "CmfExporter", fn: "exportAdPlugModule", byLayout: true } });
registerEditableFormat({ formatId: "beniTracker", label: "Beni Tracker", patternCodec: { kind: "fixed" }, exporter: { module: "CmfExporter", fn: "exportAdPlugModule", byLayout: true } });
registerEditableFormat({ formatId: "amf", label: "", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "psa", label: "Professional Sound Artists", patternCodec: { kind: "fixed" }, exporter: { module: "PSAExporter", fn: "exportPSA", ext: "psa", byLayout: true } });
registerEditableFormat({ formatId: "thomasHermann", label: "Thomas Hermann", patternCodec: { kind: "fixed" }, exporter: { module: "ThomasHermannExporter", fn: "exportThomasHermann", ext: "thm", byLayout: true } });
registerEditableFormat({ formatId: "amosMusicBank", label: "AMOS Music Bank", newSong: { template: "templates/amosMusicBank.abk" }, patternCodec: { kind: "variable" }, exporter: { module: "AMOSMusicBankExporter", fn: "exportAMOSMusicBank", ext: "abk", byLayout: true } });
registerEditableFormat({ formatId: "ams", label: "", patternCodec: { kind: "variable" }, exporter: { module: "AMSExporter", fn: "exportAMS", byLayout: true } });
registerEditableFormat({ formatId: "artOfNoise", label: "Art of Noise", patternCodec: { kind: "fixed" }, exporter: { module: "ArtOfNoiseExporter", fn: "exportArtOfNoise", byLayout: true } });
registerEditableFormat({ formatId: "aProSys", label: "A-Pro-Sys", patternCodec: { kind: "fixed" }, exporter: { module: "AProSysExporter", fn: "exportAProSys", ext: "aps", byLayout: true } });
registerEditableFormat({ formatId: "artAndMagic", label: "Art and Magic", patternCodec: { kind: "variable" }, exporter: { module: "ArtAndMagicExporter", fn: "exportArtAndMagic", ext: "aam", byLayout: true } });
registerEditableFormat({ formatId: "amComposer", label: "AM-Composer", patternCodec: { kind: "variable" }, exporter: { module: "AmComposerExporter", fn: "exportAmComposer", ext: "amc", byLayout: true } });
registerEditableFormat({ formatId: "dirkBialluch", label: "Dirk Bialluch", patternCodec: { kind: "variable" }, exporter: { module: "DirkBialluchExporter", fn: "exportDirkBialluch", ext: "tpu", byLayout: true } });
registerEditableFormat({ formatId: "benDaglish", label: "Ben Daglish", newSong: { template: "templates/benDaglish.bd", name: "Ben Daglish" }, patternCodec: { kind: "variable" }, exporter: { module: "BenDaglishExporter", fn: "exportBenDaglish", ext: "bd", byLayout: true } });
registerEditableFormat({ formatId: "c67", label: "", newSong: { template: "templates/c67.c67", name: "CDFM Composer 670" }, patternCodec: { kind: "variable" }, exporter: { module: "CDFM67Exporter", fn: "exportCDFM67", byLayout: true } });
registerEditableFormat({ formatId: "chuckBiscuits", label: "Chuck Biscuits", newSong: { template: "templates/chuckBiscuits.cba" }, patternCodec: { kind: "fixed" }, exporter: { module: "ChuckBiscuitsExporter", fn: "exportChuckBiscuits", byLayout: true } });
registerEditableFormat({ formatId: "composer667", label: "Composer 667", newSong: { template: "templates/composer667.667" }, patternCodec: { kind: "fixed" }, exporter: { module: "Composer667Exporter", fn: "exportComposer667", byLayout: true } });
registerEditableFormat({ formatId: "format669", label: "Composer 669", patternCodec: { kind: "fixed" }, exporter: { module: "Format669Exporter", fn: "exportFormat669", byLayout: true } });
registerEditableFormat({ formatId: "tonyWilliams", label: "Tony Williams", patternCodec: { kind: "variable" }, exporter: { module: "TonyWilliamsExporter", fn: "exportTonyWilliams", ext: "tw", byLayout: true } });
registerEditableFormat({ formatId: "davidWhittaker", label: "David Whittaker", newSong: { template: "templates/davidWhittaker.dw" }, patternCodec: { kind: "fixed" }, exporter: { module: "DavidWhittakerExporter", fn: "exportDavidWhittaker", byLayout: true } });
registerEditableFormat({ formatId: "deltaMusic1", label: "Delta Music", newSong: { template: "templates/deltaMusic1.dm" }, patternCodec: { kind: "fixed" }, exporter: { module: "DeltaMusic1Exporter", fn: "exportDeltaMusic1", byLayout: true } });
registerEditableFormat({ formatId: "deltaMusic2", label: "Delta Music 2", newSong: { template: "templates/deltaMusic2.dm2" }, patternCodec: { kind: "fixed" }, exporter: { module: "DeltaMusic2Exporter", fn: "exportDeltaMusic2", byLayout: true } });
registerEditableFormat({ formatId: "digiBooster", label: "DigiBooster", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "digiBoosterPro", label: "DigiBooster Pro", newSong: { template: "templates/digiBoosterPro.dbm" }, patternCodec: { kind: "variable" }, exporter: { module: "DigiBoosterProExporter", fn: "exportDigiBoosterPro", byLayout: true } });
registerEditableFormat({ formatId: "digitalMugician", label: "Digital Mugician", newSong: { template: "templates/digitalMugician.dmu" }, patternCodec: { kind: "fixed" }, exporter: { module: "DigitalMugicianExporter", fn: "exportDigitalMugician", byLayout: true } });
registerEditableFormat({ formatId: "digitalSymphony", label: "Digital Symphony", newSong: { template: "templates/digitalSymphony.dsym" }, patternCodec: { kind: "variable" }, exporter: { module: "DigitalSymphonyExporter", fn: "exportDigitalSymphony", ext: "dsym", byLayout: true } });
registerEditableFormat({ formatId: "digitalSonixChrome", label: "Digital Sonix Chrome", newSong: { template: "templates/digitalSonixChrome.dsc", name: "Digital Sonix Chrome" }, patternCodec: { kind: "fixed" }, exporter: { module: "DigitalSonixChromeExporter", fn: "exportDigitalSonixChrome", ext: "dsc", byLayout: true } });
registerEditableFormat({ formatId: "dmf", label: "", patternCodec: { kind: "variable" } });
registerEditableFormat({ formatId: "dsm_dyn", label: "", newSong: { template: "templates/dsm_dyn.dsm", name: "DSIK Sound Module" }, patternCodec: { kind: "fixed" }, exporter: { module: "DSMDynExporter", fn: "exportDSMDyn", byLayout: true } });
registerEditableFormat({ formatId: "dss", label: "Digital Sound Studio", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "dtm_204", label: "", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "dtm_pt", label: "", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "earAche", label: "EarAche", newSong: { template: "templates/earAche.ea", name: "EarAche" }, patternCodec: { kind: "fixed" }, exporter: { module: "EarAcheExporter", fn: "exportEarAche", byLayout: true } });
registerEditableFormat({ formatId: "faceTheMusic", label: "", newSong: { template: "templates/faceTheMusic.ftm", name: "Face the Music" }, patternCodec: { kind: "variable" }, exporter: { module: "FaceTheMusicExporter", fn: "exportFaceTheMusic", byLayout: true } });
registerEditableFormat({ formatId: "etx", label: "EasyTrax", patternCodec: { kind: "fixed" }, exporter: { module: "EasyTraxExporter", fn: "exportEasyTrax", byLayout: true } });
registerEditableFormat({ formatId: "far", label: "Farandole Composer", patternCodec: { kind: "fixed" }, exporter: { module: "FARExporter", fn: "exportFAR", byLayout: true } });
registerEditableFormat({ formatId: "fredEditor", label: "Fred Editor", newSong: { template: "templates/fredEditor.fred" }, patternCodec: { kind: "variable" }, exporter: { module: "FredEditorExporter", fn: "exportFredEditor", byLayout: true } });
registerEditableFormat({ formatId: "futureComposer", label: "Future Composer", patternCodec: { kind: "fixed" }, newSong: { template: "templates/futurecomposer.fc" } });
registerEditableFormat({ formatId: "futurePlayer", label: "Future Player", newSong: { template: "templates/futurePlayer.fp" }, patternCodec: { kind: "variable" }, exporter: { module: "FuturePlayerExporter", fn: "exportAsFuturePlayer", byLayout: true } });
registerEditableFormat({ formatId: "gameMusicCreator", label: "Game Music Creator", newSong: { template: "templates/gameMusicCreator.gmc" }, patternCodec: { kind: "fixed" }, exporter: { module: "GameMusicCreatorExporter", fn: "exportGameMusicCreator", byLayout: true } });
registerEditableFormat({ formatId: "gdm", label: "", patternCodec: { kind: "variable" } });
registerEditableFormat({ formatId: "gmc", label: "Game Music Creator", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "graoumfTracker2_gt2", label: "Graoumf Tracker 2", patternCodec: { kind: "fixed" }, exporter: { module: "GraoumfTracker2Exporter", fn: "exportGraoumfTracker2", ext: "gt2", byLayout: true } });
registerEditableFormat({ formatId: "graoumfTracker2_gtk4", label: "Graoumf Tracker 2", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "graoumfTracker2_gtk5", label: "Graoumf Tracker 2", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "hippelCoSo", label: "Hippel-CoSo", patternCodec: { kind: "variable" }, exporter: { module: "HippelCoSoExporter", fn: "exportAsHippelCoSo", byLayout: true }, newSong: { template: "templates/hippelCoSo.hipc", name: "Jochen Hippel CoSo" } });
registerEditableFormat({ formatId: "stoneTracker", label: "StoneTracker", patternCodec: { kind: "variable" }, exporter: { module: "StoneTrackerExporter", fn: "exportStoneTracker", ext: "spm", byLayout: true } });
registerEditableFormat({ formatId: "amigaHybrid", label: "Amiga Hybrid", patternCodec: { kind: "fixed" }, exporter: { module: "AmigaHybridExporter", fn: "exportAmigaHybrid", ext: "hyb", byLayout: true }, newSong: { template: "templates/amigaHybrid.hyb" } });
registerEditableFormat({ formatId: "daveLowe", label: "Dave Lowe", patternCodec: { kind: "variable" }, exporter: { module: "DaveLoweExporter", fn: "exportDaveLowe", ext: "dl", byLayout: true } });
registerEditableFormat({ formatId: "speedySystem", label: "", patternCodec: { kind: "variable" }, exporter: { module: "SpeedySystemExporter", fn: "exportSpeedySystem", ext: "ss", byLayout: true } });
registerEditableFormat({ formatId: "jeroenTel", label: "Jeroen Tel", patternCodec: { kind: "fixed" }, exporter: { module: "JeroenTelExporter", fn: "exportJeroenTel", ext: "jt", byLayout: true } });
registerEditableFormat({ formatId: "jochenHippelST", label: "Jochen Hippel ST", newSong: { template: "templates/jochenHippelST.hst", name: "Jochen Hippel ST" }, patternCodec: { kind: "fixed" }, exporter: { module: "JochenHippelSTExporter", fn: "exportJochenHippelST", byLayout: true } });
registerEditableFormat({ formatId: "hivelyAHX", label: "HivelyTracker", newSong: { template: "templates/ahx.ahx", name: "AHX" }, patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "hivelyHVL", label: "HivelyTracker", patternCodec: { kind: "variable" } });
registerEditableFormat({ formatId: "ice", label: "IceTracker", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "iffSmus", label: "", newSong: { template: "templates/iffSmus.smus", name: "IFF SMUS" }, patternCodec: { kind: "variable" }, exporter: { module: "IffSmusExporter", fn: "exportIffSmus", byLayout: true } });
registerEditableFormat({ formatId: "imf", label: "", patternCodec: { kind: "variable" } });
registerEditableFormat({ formatId: "ims", label: "Image's Music System", newSong: { template: "templates/ims.ims" }, patternCodec: { kind: "fixed" }, exporter: { module: "IMSExporter", fn: "exportIMS", byLayout: true } });
registerEditableFormat({ formatId: "inStereo1", label: "InStereo! 1", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "inStereo2", label: "InStereo! 2", newSong: { template: "templates/inStereo2.is20" }, patternCodec: { kind: "fixed" }, exporter: { module: "InStereo2Exporter", fn: "exportInStereo2", byLayout: true } });
registerEditableFormat({ formatId: "it", label: "IT", patternCodec: { kind: "variable" } });
registerEditableFormat({ formatId: "jamCracker", label: "JamCracker Pro", patternCodec: { kind: "fixed" }, newSong: { template: "templates/jamcracker.jam" } });
registerEditableFormat({ formatId: "karlMorton", label: "", patternCodec: { kind: "variable" } });
registerEditableFormat({ formatId: "klystrack", label: "Klystrack", newSong: { template: "templates/klystrack.kt" }, patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "kris", label: "KRIS / ChipTracker", newSong: { template: "templates/kris.kris" }, patternCodec: { kind: "fixed" }, exporter: { module: "KRISExporter", fn: "exportKRIS", ext: "kris", byLayout: true } });
registerEditableFormat({ formatId: "markII", label: "Mark II", patternCodec: { kind: "variable" }, exporter: { module: "MarkIIExporter", fn: "exportMarkII", byLayout: true } });
registerEditableFormat({ formatId: "mdl", label: "", patternCodec: { kind: "variable" }, exporter: { module: "MDLExporter", fn: "exportMDL", byLayout: true } });
registerEditableFormat({ formatId: "med_mmd0", label: "OctaMED", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "med_mmd1", label: "OctaMED", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "mfp", label: "Magnetic Fields Packer", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "ashleyHogg", label: "Ashley Hogg", patternCodec: { kind: "variable" }, exporter: { module: "AshleyHoggExporter", fn: "exportAshleyHogg", byLayout: true } });
registerEditableFormat({ formatId: "krisHatlelid", label: "Kris Hatlelid", patternCodec: { kind: "variable" }, exporter: { module: "KrisHatlelidExporter", fn: "exportKrisHatlelid", byLayout: true } });
registerEditableFormat({ formatId: "mikeDavies", label: "Mike Davies", patternCodec: { kind: "variable" }, exporter: { module: "MikeDaviesExporter", fn: "exportMikeDavies", byLayout: true } });
registerEditableFormat({ formatId: "mod", label: "MOD", patternCodec: { kind: "fixed" }, newSong: { template: "templates/protracker.mod", name: "ProTracker MOD" } });
registerEditableFormat({ formatId: "mt2", label: "", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "mtm", label: "MultiTracker", patternCodec: { kind: "fixed" }, exporter: { module: "MTMExporter", fn: "exportMTM", byLayout: true } });
registerEditableFormat({ formatId: "musicAssembler", label: "Music Assembler", newSong: { template: "templates/musicAssembler.ma" }, patternCodec: { kind: "variable" }, exporter: { module: "MusicAssemblerExporter", fn: "exportAsMusicAssembler", byLayout: true } });
registerEditableFormat({ formatId: "musicLine", label: "MusicLine Editor", newSong: { template: "templates/musicLine.ml" }, patternCodec: { kind: "variable" }, exporter: { module: "MusicLineExporter", fn: "exportMusicLineFile", ext: "ml", byLayout: true } });
registerEditableFormat({ formatId: "nru", label: "", newSong: { template: "templates/nru.nru", name: "NoiseRunner" }, patternCodec: { kind: "fixed" }, exporter: { module: "NRUExporter", fn: "exportNRU", byLayout: true } });
registerEditableFormat({ formatId: "octamed_mmd0", label: "OctaMED", patternCodec: { kind: "fixed" }, newSong: { template: "templates/octamed.mmd0", name: "OctaMED MMD0" } });
registerEditableFormat({ formatId: "octamed_mmd1", label: "OctaMED", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "oktalyzer", label: "Oktalyzer", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "paulRobotham", label: "Paul Robotham", patternCodec: { kind: "variable" }, exporter: { module: "PaulRobothamExporter", fn: "exportPaulRobotham", byLayout: true } });
registerEditableFormat({ formatId: "mmdc", label: "MMDC", patternCodec: { kind: "fixed" }, exporter: { module: "MEDExporter", fn: "exportMED", ext: "mmdc", byLayout: true } });
registerEditableFormat({ formatId: "medley", label: "Medley", patternCodec: { kind: "variable" }, exporter: { module: "MedleyExporter", fn: "exportMedley", byLayout: true } });
registerEditableFormat({ formatId: "markCooksey", label: "Mark Cooksey", patternCodec: { kind: "variable" }, exporter: { module: "MarkCookseyExporter", fn: "exportMarkCooksey", byLayout: true } });
registerEditableFormat({ formatId: "jasonPage", label: "Jason Page", patternCodec: { kind: "variable" }, exporter: { module: "JasonPageExporter", fn: "exportJasonPage", byLayout: true } });
registerEditableFormat({ formatId: "paulShields", label: "Paul Shields", patternCodec: { kind: "variable" }, exporter: { module: "PaulShieldsExporter", fn: "exportPaulShields", byLayout: true } });
registerEditableFormat({ formatId: "maniacsOfNoise", label: "Maniacs of Noise", patternCodec: { kind: "variable" }, exporter: { module: "ManiacsOfNoiseExporter", fn: "exportManiacsOfNoise", byLayout: true } });
registerEditableFormat({ formatId: "paulSummers", label: "Paul Summers", patternCodec: { kind: "variable" }, exporter: { module: "PaulSummersExporter", fn: "exportPaulSummers", byLayout: true } });
registerEditableFormat({ formatId: "quartet", label: "Quartet PSG", patternCodec: { kind: "variable" }, exporter: { module: "QuartetExporter", fn: "exportQuartet", byLayout: true } });
registerEditableFormat({ formatId: "quartetPcm", label: "Quartet", patternCodec: { kind: "fixed" }, exporter: { module: "QuartetPcmExporter", fn: "exportQuartetPcm", byLayout: true } });
registerEditableFormat({ formatId: "quartetSt", label: "Quartet ST", patternCodec: { kind: "fixed" }, exporter: { module: "QuartetExporter", fn: "exportQuartet", byLayout: true } });
registerEditableFormat({ formatId: "plm", label: "Disorder Tracker 2", patternCodec: { kind: "fixed" }, exporter: { module: "PLMExporter", fn: "exportPLM", byLayout: true } });
registerEditableFormat({ formatId: "preTracker", label: "PreTracker", exporter: { module: "PreTrackerExporter", fn: "exportAsPreTracker" } });
registerEditableFormat({ formatId: "psm", label: "", patternCodec: { kind: "variable" } });
registerEditableFormat({ formatId: "pt36", label: "ProTracker 3.6", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "ptm", label: "PolyTracker", patternCodec: { kind: "variable" }, exporter: { module: "PTMExporter", fn: "exportPTM", byLayout: true } });
registerEditableFormat({ formatId: "pumaTracker", label: "Puma Tracker", patternCodec: { kind: "variable" }, newSong: { template: "templates/pumatracker.puma" }, exporter: { module: "PumaTrackerExporter", fn: "exportPumaTrackerFile" } });
registerEditableFormat({ formatId: "quadraComposer", label: "Quadra Composer", newSong: { template: "templates/quadraComposer.emod" }, patternCodec: { kind: "fixed" }, exporter: { module: "QuadraComposerExporter", fn: "exportQuadraComposer", byLayout: true } });
registerEditableFormat({ formatId: "robHubbard", label: "Rob Hubbard", newSong: { template: "templates/robHubbard.rh" }, patternCodec: { kind: "fixed" }, exporter: { module: "RobHubbardExporter", fn: "exportRobHubbard", byLayout: true } });
// Blank: ronklaren.rk (kept as the keyboard-voice module) with one 48-row track per channel, every row instrument 0 (ADSR all 0, the
// replayer's rest) plus a note; channel 0 first names the highest instrument on a wait-0 note so every instrument stays loaded.
// A typed note writes the row's note byte and its own SetInstrument argument.
registerEditableFormat({ formatId: "ronKlaren", label: "Ron Klaren", newSong: { template: "templates/ronklaren-blank.rk", name: "Ron Klaren" }, patternCodec: { kind: "fixed" }, exporter: { module: "RonKlarenExporter", fn: "exportRonKlaren", ext: "rk", byLayout: true } });
registerEditableFormat({ formatId: "rtm", label: "", patternCodec: { kind: "variable" } });
registerEditableFormat({ formatId: "s3m", label: "S3M", patternCodec: { kind: "variable" } });
registerEditableFormat({ formatId: "sawteeth", label: "Sawteeth", newSong: { template: "templates/sawteeth.st", name: "Sawteeth" }, patternCodec: { kind: "variable" }, exporter: { module: "SawteethExporter", fn: "exportSawteeth", byLayout: true } });
registerEditableFormat({ formatId: "scumm", label: "SCUMM", newSong: { template: "templates/scumm.scumm", name: "SCUMM" }, patternCodec: { kind: "variable" }, exporter: { module: "SCUMMExporter", fn: "exportSCUMM", byLayout: true } });
registerEditableFormat({ formatId: "seanConnolly", label: "Sean Connolly", patternCodec: { kind: "variable" }, exporter: { module: "SeanConnollyExporter", fn: "exportSeanConnolly", byLayout: true } });
registerEditableFormat({ formatId: "seanConran", label: "Sean Conran", patternCodec: { kind: "variable" }, exporter: { module: "SeanConranExporter", fn: "exportSeanConran", byLayout: true } });
registerEditableFormat({ formatId: "benDaglishSID", label: "Ben Daglish SID", patternCodec: { kind: "variable" }, exporter: { module: "BenDaglishSIDExporter", fn: "exportBenDaglishSID", byLayout: true } });
registerEditableFormat({ formatId: "jasonBrooke", label: "Jason Brooke", patternCodec: { kind: "variable" }, exporter: { module: "JasonBrookeExporter", fn: "exportJasonBrooke", byLayout: true } });
registerEditableFormat({ formatId: "sidmon1", label: "", newSong: { template: "templates/sidmon1.sid1", name: "SidMon 1" }, exporter: { module: "SidMon1Exporter", fn: "exportSidMon1", byLayout: true } });
registerEditableFormat({ formatId: "sidMon1", label: "SidMon 1", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "sidMon2", label: "SidMon II", patternCodec: { kind: "variable" }, newSong: { template: "templates/sidmon2.sd2" } });
registerEditableFormat({ formatId: "sonicArranger", label: "Sonic Arranger", newSong: { template: "templates/sonicArranger.sa" }, patternCodec: { kind: "fixed" }, exporter: { module: "SonicArrangerExporter", fn: "exportSonicArranger", byLayout: true } });
registerEditableFormat({ formatId: "sonicArrangerSas", label: "Sonic Arranger SAS", patternCodec: { kind: "variable" }, exporter: { module: "SpeedyA1Exporter", fn: "exportSpeedyA1", byLayout: true } });
registerEditableFormat({ formatId: "sonixMusicDriver", label: "", patternCodec: { kind: "variable" }, synth: { synthType: "SonixSynth", controls: "SonixControls" } });
registerEditableFormat({ formatId: "sonixMusicDriverTiny", label: "", patternCodec: { kind: "variable" }, synth: { synthType: "SonixSynth", controls: "SonixControls" } });
registerEditableFormat({ formatId: "soundControl", label: "Sound Control", newSong: { template: "templates/soundControl.sc" }, patternCodec: { kind: "fixed" }, exporter: { module: "SoundControlExporter", fn: "exportSoundControl", byLayout: true } });
registerEditableFormat({ formatId: "soundFactory", label: "Sound Factory", newSong: { template: "templates/soundFactory.psf" }, patternCodec: { kind: "fixed" }, exporter: { module: "SoundFactoryExporter", fn: "exportSoundFactory", byLayout: true } });
registerEditableFormat({ formatId: "soundFactoryStub", label: "", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "soundfx", label: "Sound-FX", newSong: { template: "templates/soundfx.sfx" }, patternCodec: { kind: "fixed" }, exporter: { module: "SoundFXExporter", fn: "exportSoundFX", byLayout: true } });
registerEditableFormat({ formatId: "soundMaster", label: "Sound Master", newSong: { template: "templates/soundMaster.sm3" }, patternCodec: { kind: "fixed" }, exporter: { module: "SoundMasterExporter", fn: "exportSoundMaster", byLayout: true } });
registerEditableFormat({ formatId: "soundMon", label: "SoundMon", patternCodec: { kind: "fixed" }, newSong: { template: "templates/soundmon.bp" }, exporter: { module: "SoundMonExporter", fn: "exportAsSoundMon" } });
registerEditableFormat({ formatId: "startrekkerAM", label: "", uiName: "StarTrekker AM", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "steveTurner", label: "", patternCodec: { kind: "variable" }, exporter: { module: "SteveTurnerExporter", fn: "exportSteveTurner", byLayout: true } });
registerEditableFormat({ formatId: "stk", label: "", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "stm", label: "Scream Tracker 2", patternCodec: { kind: "fixed" }, exporter: { module: "STMExporter", fn: "exportSTM", byLayout: true } });
registerEditableFormat({ formatId: "stp", label: "", newSong: { template: "templates/stp.stp", name: "SoundTracker Pro II" }, patternCodec: { kind: "fixed" }, exporter: { module: "STPExporter", fn: "exportSTP", byLayout: true } });
registerEditableFormat({ formatId: "stx", label: "Scream Tracker Music Interface Kit", patternCodec: { kind: "variable" }, exporter: { module: "STXExporter", fn: "exportSTX", byLayout: true } });
registerEditableFormat({ formatId: "sunTronic", label: "SunTronic", newSong: { template: "templates/sunTronic.src" }, patternCodec: { kind: "variable" }, exporter: { module: "SunTronicExporter", fn: "exportAsSunTronic", byLayout: true, ext: "src" } });
registerEditableFormat({ formatId: "symphoniePro", label: "Symphonie Pro", patternCodec: { kind: "fixed" } });
registerEditableFormat({ formatId: "synthDream", label: "SynthDream", patternCodec: { kind: "variable" }, exporter: { module: "SynthDreamExporter", fn: "exportSynthDream", byLayout: true } });
registerEditableFormat({ formatId: "soundProgrammingLanguage", label: "Sound Programming Language", patternCodec: { kind: "variable" }, exporter: { module: "SoundProgrammingLanguageExporter", fn: "exportSoundProgrammingLanguage", byLayout: true } });
// Blank: voodoo.vss (kept as the keyboard-voice module) with every note a note cut (0xFF + its wait) and the one
// portamento a cut behind a repeat of the reset flags in force (same 4 bytes). A cut is the replayer's only rest: a note
// on the zero period is not silent, the instruments' period tables add to it. exportVoodooSupreme writes a typed note over a cut.
registerEditableFormat({ formatId: "uade_vss", label: "Voodoo Supreme", newSong: { template: "templates/voodoo-blank.vss", name: "Voodoo Supreme" }, patternCodec: { kind: "variable" }, exporter: { module: "VoodooSupremeExporter", fn: "exportVoodooSupreme", byLayout: true } });
registerEditableFormat({ formatId: "timFollin", label: "Tim Follin", patternCodec: { kind: "variable" }, exporter: { module: "TimFollinExporter", fn: "exportTimFollin", byLayout: true } });
registerEditableFormat({ formatId: "beathoven", label: "Beathoven Synthesizer", patternCodec: { kind: "variable" }, exporter: { module: "BeathovenExporter", fn: "exportBeathoven", byLayout: true } });
registerEditableFormat({ formatId: "midiLoriciel", label: "MIDI Loriciel", patternCodec: { kind: "variable" }, exporter: { module: "MIDILoricielExporter", fn: "exportMIDILoriciel" } });
registerEditableFormat({ formatId: "musicMaker", label: "Music Maker", patternCodec: { kind: "variable" }, exporter: { module: "MusicMakerExporter", fn: "exportMusicMaker" } });
registerEditableFormat({ formatId: "ayStructured", label: "AY (STRC)", patternCodec: { kind: "variable" }, exporter: { module: "StrcExporter", fn: "exportStrc" } });
registerEditableFormat({ formatId: "howieDavies", label: "Howie Davies", patternCodec: { kind: "variable" }, exporter: { module: "HowieDaviesExporter", fn: "exportHowieDavies", byLayout: true } });
registerEditableFormat({ formatId: "thePlayer40", label: "The Player 4.0A", patternCodec: { kind: "variable" }, exporter: { module: "ThePlayer40Exporter", fn: "exportThePlayer40", byLayout: true } });
registerEditableFormat({ formatId: "riffRaff", label: "Riff Raff", patternCodec: { kind: "variable" }, exporter: { module: "RiffRaffExporter", fn: "exportRiffRaff", byLayout: true } });
registerEditableFormat({ formatId: "dynamicSynthesizer", label: "Dynamic Synthesizer", patternCodec: { kind: "variable" }, exporter: { module: "DynamicSynthesizerExporter", fn: "exportDynamicSynthesizer", byLayout: true } });
registerEditableFormat({ formatId: "synthesis", label: "Synthesis", newSong: { template: "templates/synthesis.syn" }, patternCodec: { kind: "fixed" }, exporter: { module: "SynthesisExporter", fn: "exportSynthesis", byLayout: true } });
registerEditableFormat({ formatId: "tcbTracker", label: "TCB Tracker", newSong: { template: "templates/tcbTracker.tcb" }, patternCodec: { kind: "fixed" }, exporter: { module: "TCBTrackerExporter", fn: "exportTCBTracker", byLayout: true } });
registerEditableFormat({ formatId: "tfmx", label: "TFMX", newSong: { template: "templates/tfmx.rocknroll" }, patternCodec: { kind: "fixed" }, exporter: { module: "TFMXExporter", fn: "exportTFMX", byLayout: true } });
registerEditableFormat({ formatId: "ult", label: "", patternCodec: { kind: "variable" }, exporter: { module: "ULTExporter", fn: "exportULT", byLayout: true } });
registerEditableFormat({ formatId: "unic", label: "", newSong: { template: "templates/unic.unic", name: "UNIC Tracker" }, patternCodec: { kind: "fixed" }, exporter: { module: "UNICExporter", fn: "exportUNIC", byLayout: true } });
registerEditableFormat({ formatId: "xm", label: "XM", patternCodec: { kind: "variable" } });
registerEditableFormat({ formatId: "xmf", label: "XMF", newSong: { template: "templates/xmf.xmf" }, patternCodec: { kind: "fixed" }, exporter: { module: "XMFExporter", fn: "exportXMF", byLayout: true } });
registerEditableFormat({ formatId: "zoundMonitor", label: "Zound Monitor", newSong: { template: "templates/zoundMonitor.sng" }, patternCodec: { kind: "fixed" }, exporter: { module: "ZoundMonitorExporter", fn: "exportZoundMonitor", byLayout: true } });
// Editor-owned formats (no pattern codec here): the wizard opens their template, which loads into the format's own editor.
registerEditableFormat({ formatId: "goattracker", label: "", newSong: { template: "templates/goattracker.sng", name: "GoatTracker Ultra" } });
registerEditableFormat({ formatId: "furnace", label: "", newSong: { template: "templates/furnace.fur", name: "Furnace" } });
registerEditableFormat({ formatId: "hively", label: "", newSong: { template: "templates/hively.hvl", name: "HivelyTracker" } });
// SID Factory II's own New: the editor's default driver (config.ini Editor.Driver.Default), shipped with empty tables.
registerEditableFormat({ formatId: "sidfactory2", label: "", newSong: { template: "templates/sidfactory2.sf2", name: "SID Factory II" } });
// CheeseCutter's own New: player_v4.acme assembled with ACME into an empty song (tools/build-cheesecutter-blank.ts).
registerEditableFormat({ formatId: "cheesecutter", label: "", newSong: { template: "templates/cheesecutter.ct", name: "CheeseCutter" } });
// MaxTrax: contraptionzack-march.mxtx with its note events removed, samples kept (tools/build-maxtrax-blank.ts).
registerEditableFormat({ formatId: "maxTrax", label: "", newSong: { template: "templates/maxtrax.mxtx", name: "MaxTrax" } });

// -- Instrument kinds each format can hold (N14). Formats not listed stay unlocked.
// Sample-only trackers hold sampled instruments; synth trackers add their own
// engine kind (native and WASM variants). Verified against every fixture by
// src/lib/formats/__tests__/formatInstrumentSets.test.ts.
const SAMPLED: SynthType[] = ['Sampler', 'Player'];
const SAMPLE_ONLY = ['chuckBiscuits', 'composer667', 'digiBoosterPro', 'digitalSymphony', 'dsm_dyn', 'iffSmus', 'ims', 'kris', 'mod', 'stp', 'tcbTracker', 'unic', 'xmf', 'amosMusicBank'];
for (const id of SAMPLE_ONLY) setFormatInstruments(id, SAMPLED);
const WITH_SYNTH: Record<string, SynthType[]> = {
  activisionPro: ['ActivisionProWasmSynth'],
  actionamics: ['ActionamicsWasmSynth'],
  benDaglish: ['BenDaglishSynth'],
  c67: ['OPL3'],
  davidWhittaker: ['DavidWhittakerSynth', 'DavidWhittakerWasmSynth'],
  deltaMusic1: ['DeltaMusic1Synth', 'DeltaMusic1WasmSynth', 'Synth'],
  deltaMusic2: ['DeltaMusic2Synth', 'DeltaMusic2WasmSynth'],
  digitalMugician: ['DigMugSynth', 'DigMugWasmSynth'],
  digitalSonixChrome: ['SonixSynth'],
  faceTheMusic: ['FaceTheMusicWasmSynth'],
  fredEditor: ['FredSynth', 'FredReplayerWasmSynth2'],
  futureComposer: ['FCSynth', 'FutureComposerWasmSynth'],
  futurePlayer: ['FuturePlayerSynth'],
  hippelCoSo: ['HippelCoSoSynth', 'HippelSynth'],
  jochenHippelST: ['HippelStSynth', 'HippelSynth'],
  inStereo2: ['InStereo2Synth', 'InStereo2WasmSynth'],
  jamCracker: ['JamCrackerSynth'],
  jxs: ['JxsSynth', 'JxsWasmSynth'],
  kdm: ['KdmWasmSynth'],
  organya: ['OrganyaSynth'],
  amigaHybrid: ['AmigaHybridSynth'],
  piyoPiyo: ['PiyoPiyoSynth'],
  monotone: ['MonotoneWasmSynth'],
  musicAssembler: ['MusicAssemblerSynth'],
  musicLine: ['MusicLineSynth'],
  gameMusicCreator: ['GmcWasmSynth'],
  soundfx: ['SoundFxWasmSynth'],
  med_mmd0: ['OctaMEDSynth'],
  octamed_mmd0: ['OctaMEDSynth'],
  pumaTracker: ['PumaTrackerSynth'],
  quadraComposer: ['QuadraComposerWasmSynth'],
  robHubbard: ['RobHubbardSynth'],
  sawteeth: ['SawteethSynth'],
  sidmon1: ['SidMon1Synth'],
  sidMon2: ['SidMonSynth', 'SidMon2Synth'],
  sonicArranger: ['SonicArrangerSynth', 'SonicArrangerWasmSynth'],
  soundControl: ['SoundControlWasmSynth'],
  soundMon: ['SoundMonSynth', 'SoundMonWasmSynth', 'Synth'],
  sunTronic: ['SunTronicSynth', 'Synth'],
  tfmx: ['TFMXSynth', 'TFMXModuleSynth'],
};
for (const [id, types] of Object.entries(WITH_SYNTH)) setFormatInstruments(id, [...SAMPLED, ...types]);
registerEditableFormat({ formatId: "majortom", label: "Major Tom", patternCodec: { kind: "fixed" }, exporter: { module: "MajorTomExporter", fn: "exportMajorTom", byLayout: true } });
registerEditableFormat({ formatId: "customMade", label: "Custom Made", patternCodec: { kind: "fixed" }, exporter: { module: "CustomMadeExporter", fn: "exportCustomMade", byLayout: true } });
registerEditableFormat({ formatId: "infogrames", label: "Infogrames", patternCodec: { kind: "fixed" }, exporter: { module: "InfogramesExporter", fn: "exportInfogrames", byLayout: true } });
registerEditableFormat({ formatId: "forgottenWorlds", label: "Forgotten Worlds", patternCodec: { kind: "fixed" }, exporter: { module: "ForgottenWorldsExporter", fn: "exportForgottenWorlds", byLayout: true } });
registerEditableFormat({ formatId: "lme", label: "Leggless Music Editor", patternCodec: { kind: "fixed" }, exporter: { module: "LMEExporter", fn: "exportLME", byLayout: true } });
registerEditableFormat({ formatId: "silmarils", label: "Silmarils", patternCodec: { kind: "fixed" }, exporter: { module: "SilmarilsExporter", fn: "exportSilmarils", byLayout: true } });
registerEditableFormat({ formatId: "pierreAdane", label: "Pierre Adane Packer", patternCodec: { kind: "fixed" }, exporter: { module: "PierreAdaneExporter", fn: "exportPierreAdane", byLayout: true } });
registerEditableFormat({ formatId: "synthPack", label: "SynthPack", patternCodec: { kind: "fixed" }, exporter: { module: "SynthPackExporter", fn: "exportSynthPack", byLayout: true } });
registerEditableFormat({ formatId: "maximumEffect", label: "Maximum Effect", patternCodec: { kind: "fixed" }, exporter: { module: "MaximumEffectExporter", fn: "exportMaximumEffect", byLayout: true } });
registerEditableFormat({ formatId: "desire", label: "Desire", patternCodec: { kind: "variable" }, exporter: { module: "DesireExporter", fn: "exportDesire", byLayout: true } });
registerEditableFormat({ formatId: "peterVerswyvelenPacker", label: "Peter Verswyvelen Packer", patternCodec: { kind: "fixed" }, exporter: { module: "PeterVerswyvelenPackerExporter", fn: "exportPeterVerswyvelenPacker", byLayout: true } });
registerEditableFormat({ formatId: "dariusZendeh", label: "Darius Zendeh", patternCodec: { kind: "fixed" }, exporter: { module: "DariusZendehExporter", fn: "exportDariusZendeh", byLayout: true, ext: "dz" } });
registerEditableFormat({ formatId: "tronic", label: "Tronic", patternCodec: { kind: "fixed" }, exporter: { module: "TronicExporter", fn: "exportTronic", byLayout: true, ext: "dp" } });
registerEditableFormat({ formatId: "fredGray", label: "Fred Gray", patternCodec: { kind: "fixed" }, exporter: { module: "FredGrayExporter", fn: "exportFredGray", byLayout: true, ext: "gray" } });
registerEditableFormat({ formatId: "fcBsi", label: "Future Composer BSI", patternCodec: { kind: "fixed" }, exporter: { module: "FCBSIExporter", fn: "exportFCBSI", byLayout: true, ext: "bsi" } });

// ── UI capability blocks (plan 2026-12-06 format-relevant UI, Phase 0) ──────
// Core families only; every other format stays unrestricted (owner answer 3).
// Inert ids (it, s3m, furnace ...) get an empty-label descriptor: setFormatUi.
// ProTracker stores effects 0-F only (E-commands ride on effTyp 14).
setFormatUi("mod", { family: "sample-tracker", usesSamples: true, chipFamilies: ["pcm"], macros: false, wavetables: false, filter: "none", limits: "MOD", effectTypes: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], noteColumns: 1, effectColumns: 1 });
setFormatUi("xm", { family: "pc-tracker", usesSamples: true, chipFamilies: ["pcm"], macros: false, wavetables: false, filter: "none", limits: "XM", noteColumns: 1, effectColumns: 2 }, "FastTracker 2 XM");
setFormatUi("it", { family: "pc-tracker", usesSamples: true, chipFamilies: ["pcm"], macros: false, wavetables: false, filter: "generic", limits: "IT", noteColumns: 1, effectColumns: 2 }, "Impulse Tracker IT");
setFormatUi("s3m", { family: "pc-tracker", usesSamples: true, chipFamilies: ["pcm"], macros: false, wavetables: false, filter: "none", limits: "S3M", noteColumns: 1, effectColumns: 1 }, "Scream Tracker S3M");
// chipFamilies absent: Furnace chips vary per song; songCapabilities derives them from furnaceNative.chipIds (furnaceChipFamilies.ts).
setFormatUi("furnace", { family: "chip-fm", macros: true, wavetables: true }, "Furnace");
setFormatUi("goattracker", { family: "sid", usesSamples: false, chipFamilies: ["sid"], macros: false, wavetables: false, filter: "sid" }, "GoatTracker");
setFormatUi("sidfactory2", { family: "sid", usesSamples: false, chipFamilies: ["sid"], macros: false, wavetables: false, filter: "sid" }, "SID Factory II");
setFormatUi("cheesecutter", { family: "sid", usesSamples: false, chipFamilies: ["sid"], macros: false, wavetables: false, filter: "sid" }, "CheeseCutter");
setFormatUi("sid", { family: "stream", hasPatternGrid: false, usesSamples: false, chipFamilies: ["sid"], macros: false, wavetables: false, filter: "sid", timeMode: true }, "SID file");
setFormatUi("hively", { family: "synth-engine", usesSamples: false, chipFamilies: ["wavetable"], macros: false, filter: "generic", limits: "HVL" }, "HivelyTracker");
setFormatUi("klystrack", { family: "synth-engine", usesSamples: true, macros: false, filter: "generic" }, "Klystrack");
setFormatUi("tfmx", { family: "synth-engine", usesSamples: true, chipFamilies: ["pcm"], macros: false, wavetables: false, filter: "none", rowLabel: "STEP" });
setFormatUi("sc68", { family: "stream", hasPatternGrid: false, usesSamples: false, chipFamilies: ["psg"], macros: false, wavetables: false, filter: "none", timeMode: true }, "SC68");
setFormatUi("musicLine", { family: "synth-engine", usesSamples: true, chipFamilies: ["pcm"], macros: false, filter: "none" });
// Column set only (the original editor's row: note, sample, one command). Every feature stays unrestricted.
// Not listed on purpose: Sonic Arranger, Future Composer and Symphonie Pro importers write the volume column.
setFormatUi("oktalyzer", { family: "sample-tracker", volumeColumn: false, effectColumns: 1 });
setFormatUi("multiMediaSound", { family: "sample-tracker", volumeColumn: false, effectColumns: 1, perChannelRowNumbers: true, onOffChannelHeader: true });
setFormatUi("musicAssembler", { family: "synth-engine", volumeColumn: false, effectColumns: 1 });
// PreTracker cells: note, instrument, one command + parameter (PreTrackerParser 3-byte cell).
setFormatUi("preTracker", { family: "synth-engine", volumeColumn: false, effectColumns: 1 });
// StarTrekker AM keeps ProTracker cells: note, sample, one effect.
setFormatUi("startrekkerAM", { family: "sample-tracker", volumeColumn: false, effectColumns: 1 });
// Fred Editor keeps its command columns (channel effectCols); only the volume column goes.
setFormatUi("fredEditor", { family: "synth-engine", volumeColumn: false, rowLabel: "Pos", sourcePatternLabel: { prefix: "Pattern ", digits: 3 } });
// Sonic Arranger keeps every column (owner: volume stays); only the gutter header follows the editor.
setFormatUi("sonicArranger", { family: "synth-engine", rowLabel: "Pos", sourcePatternLabel: { prefix: "CP:", digits: 4 } });
// MED (MMD0) and OctaMED (MMD1 and later): note, instrument, one command. MEDParser never writes volume or effect 2.
setFormatUi("med_mmd0", { family: "sample-tracker", volumeColumn: false, effectColumns: 1 });
setFormatUi("med_mmd1", { family: "sample-tracker", volumeColumn: false, effectColumns: 1 });
// libopenmpt-played formats whose files have no note-off byte (OpenMPT Load_669/mtm/far/plm/stp/unic/nru never
// emit NOTE_KEYOFF/NOTECUT, the exporters cannot store one): CapsLock warns instead of writing an === the file cannot keep.
// STM is left out: its files store a note cut (-0-, Load_stm.cpp NOTE_NOTECUT).
for (const id of ["format669", "mtm", "far", "plm"]) setFormatUi(id, { family: "pc-tracker", noteOff: false });
for (const id of ["stp", "unic", "nru"]) setFormatUi(id, { family: "sample-tracker", noteOff: false });
// Dedicated editors per format (labels are the ones the tracker view and controls bar show).
setFormatEditor("goattracker", { mode: "goattracker", label: "GoatTracker", transport: "own" });
setFormatEditor("hively", { mode: "hively", label: "AHX / Hively" });
setFormatEditor("klystrack", { mode: "klystrack", label: "Klystrack" });
setFormatEditor("jamCracker", { mode: "jamcracker", label: "JamCracker", transport: "wasm" });
setFormatEditor("sidfactory2", { mode: "sidfactory2", label: "SID Factory II" });
setFormatEditor("cheesecutter", { mode: "cheesecutter", label: "CheeseCutter" });
setFormatEditor("musicLine", { mode: "musicline", label: "MusicLine", transport: "wasm", wasmSongPosition: true });
setFormatEditor("furnace", { mode: "furnace", label: "Furnace" });
setFormatEditor("tfmx", { mode: "tfmx", label: "TFMX" });
setFormatEditor("maxTrax", { mode: "maxtrax", label: "MaxTrax" });
setFormatEditor("sunTronic", { mode: "suntronic", label: "SunTronic" });
setFormatEditor("sc68", { mode: "sc68" });
// PC trackers write sample instruments only; out-of-family instruments stay editable, marked not exportable (answer 7).
for (const id of ["xm", "it", "s3m"]) setFormatInstruments(id, SAMPLED);
