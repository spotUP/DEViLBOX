# Exporters and who writes their pattern cells (2026-12-24)

Source of the list: the dispatch table (NATIVE_EXPORTERS in src/lib/export/nativeExportRouter.ts and the byLayout exporters of src/lib/formats/EditableFormatRegistry.builtins.ts).
"Own cell writing" is read from the exporter module itself: yes = it neither uses the layout patcher nor calls the format encoder. A shared helper module it imports is not followed.
Verdicts: src/lib/export/__tests__/exporterOnlyEditedCell.test.ts (open the song, type into one cell, export, open the result, compare the whole grid).
ok = the edit and only the edit came back; refused = the grid refused it with a warning; named = the export warns or stops; LOST = silently gone; OTHER CELLS = something else changed.
Run 1 was made BEFORE the refusal fix and counted cells that share one stored cell as OTHER CELLS (and stopped at 73 formats). Run 2 has both corrected.

221 exporters, 144 write cells themselves, 186 songs measured (1 in run 2).

| Format | Reached by | Module | Own cell writing | Encoder in the layout | Note | Instrument alone | Effect alone | Run |
|---|---|---|---|---|---|---|---|---|
| actionamics | layoutExporter | ActionamicsExporter | yes | variable | ok | refused | ok | 5 |
| jxs | layoutExporter | JxsExporter | yes | fixed | ok | ok | ok | 5 |
| pt41 | layoutExporter | ProTracker4Exporter | no (layout patcher) | fixed | ok | ok | ok | 5 |
| davidHanney | layoutExporter | DavidHanneyExporter | no (layout patcher) | fixed | ok | ok | refused | 5 |
| ems | layoutExporter | EmsExporter | no (layout patcher) | fixed | ok | ok | ok | 5 |
| fashionTracker | layoutExporter | FashionTrackerExporter | no (layout patcher) | fixed | ok | ok | ok | 5 |
| emsv6 | layoutExporter | EmsV6Exporter | yes | variable | not measured (unexpected fetch in test: /uade/UADE.wasm?v=1798117896415) | not measured (unexpected fetch in test: /uade/UADE.wasm?v=1798117896415) | not measured (unexpected fetch in test: /uade/UADE.wasm?v=1798117896415) | 5 |
| jankoMrsicFlogel | layoutExporter | JankoMrsicFlogelExporter | yes | variable | ok | refused | refused | 5 |
| specialFX | layoutExporter | SpecialFXExporter | yes | variable | ok | refused | refused | 5 |
| steveBarrett | layoutExporter | SteveBarrettExporter | yes | variable | ok | refused | named | 5 |
| robHubbardST | layoutExporter | RobHubbardSTExporter | yes | variable | not measured (unexpected fetch in test: /uade/UADE.wasm?v=1798118019904) | not measured (unexpected fetch in test: /uade/UADE.wasm?v=1798118019904) | not measured (unexpected fetch in test: /uade/UADE.wasm?v=1798118019904) | 5 |
| richardJoseph | layoutExporter | RichardJosephExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| tfmx7v | layoutExporter | Tfmx7vExporter | yes | fixed | not measured (no such cell) | refused | refused | 5 |
| jesperOlsen | layoutExporter | JesperOlsenExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| wallyBeben | layoutExporter | WallyBebenExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| tomyTracker | layoutExporter | TomyTrackerExporter | no (layout patcher) | fixed | ok | ok | ok | 5 |
| glueMon | layoutExporter | GlueMonExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| multiMediaSound | layoutExporter | MultiMediaSoundExporter | no (layout patcher) | fixed | ok | ok | ok | 5 |
| tme | layoutExporter | TMEExporter | no (layout patcher) | fixed | ok | ok | refused | 5 |
| coreDesign | layoutExporter | CoreDesignExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| anders0land | layoutExporter | Anders0landExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| soundPlayer | layoutExporter | SoundPlayerExporter | no (layout patcher) | fixed | ok | ok | ok | 5 |
| mcmd | layoutExporter | McmdExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| organya | layoutExporter | OrganyaExporter | yes | fixed | ok | refused | refused | 5 |
| pmd | layoutExporter | PMDExporter | yes | variable | ok | refused | refused | 5 |
| piyoPiyo | layoutExporter | PiyoPiyoExporter | yes | fixed | ok | refused | refused | 5 |
| kdm | layoutExporter | KdmExporter | yes | fixed | not measured (flysong.kdm: KDM needs its instrument bank waves.kwv. Open it together with the song (it s) | not measured (flysong.kdm: KDM needs its instrument bank waves.kwv. Open it together with the song (it s) | not measured (flysong.kdm: KDM needs its instrument bank waves.kwv. Open it together with the song (it s) | 5 |
| monotone | layoutExporter | MonotoneExporter | yes | fixed | ok | refused | ok | 5 |
| activisionPro | layoutExporter | ActivisionProExporter | yes | fixed | ok | refused | refused | 5 |
| creativeMusicFile | layoutExporter | CmfExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| lucasArtsAdLib | layoutExporter | CmfExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| hscTracker | layoutExporter | CmfExporter | no (layout patcher) | fixed | ok | ok | ok | 5 |
| visualComposer | layoutExporter | CmfExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| psa | layoutExporter | PSAExporter | no (layout patcher) | fixed | ok | refused | ok | 5 |
| thomasHermann | layoutExporter | ThomasHermannExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| amosMusicBank | layoutExporter | AMOSMusicBankExporter | yes | variable | not measured (no such cell) | refused | refused | 5 |
| ams | layoutExporter | AMSExporter | yes | variable | ok | ok | ok | 5 |
| artOfNoise | layoutExporter | ArtOfNoiseExporter | yes | fixed | ok | ok | ok | 5 |
| aProSys | layoutExporter | AProSysExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| artAndMagic | layoutExporter | ArtAndMagicExporter | yes | variable | ok | refused | refused | 5 |
| amComposer | layoutExporter | AmComposerExporter | yes | variable | ok | refused | ok | 5 |
| dirkBialluch | layoutExporter | DirkBialluchExporter | yes | variable | ok | named | named | 5 |
| benDaglish | layoutExporter | BenDaglishExporter | yes | variable | ok | refused | refused | 5 |
| c67 | layoutExporter | CDFM67Exporter | yes | variable | ok | refused | refused | 5 |
| chuckBiscuits | layoutExporter | ChuckBiscuitsExporter | yes | fixed | not measured (no such cell) | ok | ok | 5 |
| composer667 | layoutExporter | Composer667Exporter | no (layout patcher) | fixed | ok | refused | ok | 5 |
| format669 | layoutExporter | Format669Exporter | no (layout patcher) | fixed | ok | refused | ok | 5 |
| tonyWilliams | layoutExporter | TonyWilliamsExporter | yes | variable | ok | refused | named | 5 |
| davidWhittaker | layoutExporter | DavidWhittakerExporter | yes | fixed | ok | named | named | 5 |
| deltaMusic1 | layoutExporter | DeltaMusic1Exporter | no (layout patcher) | fixed | ok | refused | ok | 5 |
| deltaMusic2 | layoutExporter | DeltaMusic2Exporter | no (layout patcher) | fixed | ok | refused | ok | 5 |
| digiBoosterPro | layoutExporter | DigiBoosterProExporter | yes | variable | ok | ok | ok | 5 |
| digitalMugician | layoutExporter | DigitalMugicianExporter | yes | fixed | ok | refused | refused | 5 |
| digitalSymphony | layoutExporter | DigitalSymphonyExporter | yes | variable | ok | ok | ok | 5 |
| digitalSonixChrome | layoutExporter | DigitalSonixChromeExporter | no (format encoder) | fixed | ok | refused | refused | 5 |
| dsm_dyn | layoutExporter | DSMDynExporter | yes | fixed | not measured (no such cell) | ok | ok | 5 |
| earAche | layoutExporter | EarAcheExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| faceTheMusic | layoutExporter | FaceTheMusicExporter | yes | variable | ok | ok | ok | 5 |
| etx | layoutExporter | EasyTraxExporter | yes | fixed | not measured | not measured | not measured |  |
| far | layoutExporter | FARExporter | no (layout patcher) | fixed | ok | refused | ok | 5 |
| fredEditor | layoutExporter | FredEditorExporter | yes | variable | ok | refused | refused | 5 |
| futurePlayer | layoutExporter | FuturePlayerExporter | yes | variable | ok | refused | refused | 5 |
| gameMusicCreator | layoutExporter | GameMusicCreatorExporter | yes | fixed | ok | ok | ok | 5 |
| graoumfTracker2_gt2 | layoutExporter | GraoumfTracker2Exporter | yes | fixed | ok | ok | ok | 5 |
| hippelCoSo | layoutExporter | HippelCoSoExporter | yes | variable | ok | refused | refused | 5 |
| stoneTracker | layoutExporter | StoneTrackerExporter | no (layout patcher) | variable | ok | refused | ok | 5 |
| amigaHybrid | layoutExporter | AmigaHybridExporter | no (layout patcher) | fixed | ok | ok | ok | 5 |
| daveLowe | layoutExporter | DaveLoweExporter | no (layout patcher) | variable | ok | refused | refused | 5 |
| speedySystem | layoutExporter | SpeedySystemExporter | yes | variable | ok | refused | refused | 5 |
| jeroenTel | layoutExporter | JeroenTelExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| jochenHippelST | layoutExporter | JochenHippelSTExporter | yes | fixed | ok | refused | refused | 5 |
| iffSmus | layoutExporter | IffSmusExporter | yes | variable | ok | refused | refused | 5 |
| ims | layoutExporter | IMSExporter | yes | fixed | ok | ok | ok | 5 |
| inStereo2 | layoutExporter | InStereo2Exporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| kris | layoutExporter | KRISExporter | no (format encoder) | fixed | not measured (no such cell) | not measured (no such cell) | not measured (no such cell) | 5 |
| markII | layoutExporter | MarkIIExporter | yes | variable | ok | refused | refused | 5 |
| mdl | layoutExporter | MDLExporter | yes | variable | ok | ok | ok | 5 |
| ashleyHogg | layoutExporter | AshleyHoggExporter | yes | variable | ok | refused | refused | 5 |
| krisHatlelid | layoutExporter | KrisHatlelidExporter | yes | variable | ok | refused | refused | 5 |
| mikeDavies | layoutExporter | MikeDaviesExporter | yes | variable | ok | refused | refused | 5 |
| mtm | layoutExporter | MTMExporter | no (layout patcher) | fixed | ok | ok | ok | 5 |
| musicAssembler | layoutExporter | MusicAssemblerExporter | yes | variable | ok | refused | refused | 5 |
| musicLine | layoutExporter | MusicLineExporter | yes | variable | ok | ok | ok | 5 |
| nru | layoutExporter | NRUExporter | yes | fixed | ok | refused | refused | 5 |
| paulRobotham | layoutExporter | PaulRobothamExporter | yes | variable | ok | refused | refused | 5 |
| mmdc | layoutExporter | MEDExporter | no (format encoder) | fixed | ok | ok | ok | 5 |
| medley | layoutExporter | MedleyExporter | yes | variable | ok | named | named | 5 |
| markCooksey | layoutExporter | MarkCookseyExporter | yes | variable | ok | refused | refused | 5 |
| jasonPage | layoutExporter | JasonPageExporter | yes | variable | not measured (unedited export: jasonPage has no notes below C-0, and this song has 4 notes in the octave) | not measured | not measured | 5 |
| paulShields | layoutExporter | PaulShieldsExporter | yes | variable | ok | named | named | 5 |
| maniacsOfNoise | layoutExporter | ManiacsOfNoiseExporter | yes | variable | ok | named | named | 5 |
| paulSummers | layoutExporter | PaulSummersExporter | yes | variable | ok | refused | refused | 5 |
| quartet | layoutExporter | QuartetExporter | no (layout patcher) | variable | ok | named | named | 5 |
| quartetPcm | layoutExporter | QuartetPcmExporter | yes | fixed | ok | refused | refused | 5 |
| quartetSt | layoutExporter | QuartetExporter | no (layout patcher) | fixed | named | refused | refused | 5 |
| plm | layoutExporter | PLMExporter | no (layout patcher) | fixed | ok | ok | ok | 5 |
| ptm | layoutExporter | PTMExporter | yes | variable | ok | ok | ok | 5 |
| quadraComposer | layoutExporter | QuadraComposerExporter | no (layout patcher) | fixed | ok | ok | ok | 5 |
| robHubbard | layoutExporter | RobHubbardExporter | yes | fixed | ok | refused | refused | 5 |
| ronKlaren | layoutExporter | RonKlarenExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| sawteeth | layoutExporter | SawteethExporter | yes | variable | ok | ok | ok | 5 |
| scumm | layoutExporter | SCUMMExporter | yes | variable | ok | refused | refused | 5 |
| seanConnolly | layoutExporter | SeanConnollyExporter | yes | variable | ok | refused | refused | 5 |
| seanConran | layoutExporter | SeanConranExporter | yes | variable | ok | refused | refused | 5 |
| benDaglishSID | layoutExporter | BenDaglishSIDExporter | yes | variable | ok | refused | refused | 5 |
| jasonBrooke | layoutExporter | JasonBrookeExporter | yes | variable | ok | named | named | 5 |
| sidmon1 | layoutExporter | SidMon1Exporter | yes | none | ok | ok | named | 5 |
| sonicArranger | layoutExporter | SonicArrangerExporter | no (layout patcher) | fixed | ok | ok | ok | 5 |
| sonicArrangerSas | layoutExporter | SpeedyA1Exporter | yes | variable | ok | named | named | 5 |
| soundControl | layoutExporter | SoundControlExporter | no (format encoder) | fixed | ok | refused | refused | 5 |
| soundFactory | layoutExporter | SoundFactoryExporter | yes | fixed | ok | refused | refused | 5 |
| soundfx | layoutExporter | SoundFXExporter | yes | fixed | ok | ok | refused | 5 |
| soundMaster | layoutExporter | SoundMasterExporter | yes | fixed | ok | refused | refused | 5 |
| steveTurner | layoutExporter | SteveTurnerExporter | yes | variable | ok | refused | refused | 5 |
| stm | layoutExporter | STMExporter | no (layout patcher) | fixed | ok | ok | ok | 5 |
| stp | layoutExporter | STPExporter | no (layout patcher) | fixed | ok | ok | ok | 5 |
| stx | layoutExporter | STXExporter | yes | variable | ok | ok | ok | 5 |
| sunTronic | layoutExporter | SunTronicExporter | no (layout patcher) | variable | ok | refused | ok | 5 |
| synthDream | layoutExporter | SynthDreamExporter | yes | variable | ok | named | named | 5 |
| soundProgrammingLanguage | layoutExporter | SoundProgrammingLanguageExporter | yes | variable | ok | named | refused | 5 |
| uade_vss | layoutExporter | VoodooSupremeExporter | yes | variable | ok | refused | refused | 5 |
| timFollin | layoutExporter | TimFollinExporter | yes | variable | ok | refused | named | 5 |
| beathoven | layoutExporter | BeathovenExporter | yes | variable | ok | refused | refused | 5 |
| howieDavies | layoutExporter | HowieDaviesExporter | yes | variable | ok | refused | refused | 5 |
| thePlayer40 | layoutExporter | ThePlayer40Exporter | yes | variable | ok | ok | ok | 5 |
| riffRaff | layoutExporter | RiffRaffExporter | yes | variable | ok | refused | refused | 5 |
| dynamicSynthesizer | layoutExporter | DynamicSynthesizerExporter | yes | variable | ok | named | named | 5 |
| synthesis | layoutExporter | SynthesisExporter | no (layout patcher) | fixed | ok | refused | ok | 5 |
| tcbTracker | layoutExporter | TCBTrackerExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| tfmx | layoutExporter | TFMXExporter | no (format encoder) | fixed | ok | refused | refused | 5 |
| ult | layoutExporter | ULTExporter | yes | variable | ok | ok | ok | 5 |
| unic | layoutExporter | UNICExporter | yes | fixed | ok | ok | ok | 5 |
| xmf | layoutExporter | XMFExporter | yes | fixed | not measured (no such cell) | ok | ok | 5 |
| zoundMonitor | layoutExporter | ZoundMonitorExporter | yes | fixed | ok | ok | ok | 5 |
| majortom | layoutExporter | MajorTomExporter | no (layout patcher) | fixed | ok | refused | ok | 5 |
| customMade | layoutExporter | CustomMadeExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| infogrames | layoutExporter | InfogramesExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| forgottenWorlds | layoutExporter | ForgottenWorldsExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| lme | layoutExporter | LMEExporter | no (layout patcher) | fixed | ok | named | refused | 5 |
| silmarils | layoutExporter | SilmarilsExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| pierreAdane | layoutExporter | PierreAdaneExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| synthPack | layoutExporter | SynthPackExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| maximumEffect | layoutExporter | MaximumEffectExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| desire | layoutExporter | DesireExporter | yes | variable | ok | refused | refused | 5 |
| peterVerswyvelenPacker | layoutExporter | PeterVerswyvelenPackerExporter | no (layout patcher) | fixed | ok | ok | ok | 5 |
| dariusZendeh | layoutExporter | DariusZendehExporter | no (layout patcher) | fixed | not measured (unexpected fetch in test: /uade/UADE.wasm?v=1798110154020) | not measured (unexpected fetch in test: /uade/UADE.wasm?v=1798110154020) | not measured (unexpected fetch in test: /uade/UADE.wasm?v=1798110154020) | 2 |
| tronic | layoutExporter | TronicExporter | no (layout patcher) | fixed | ok | ok | ok | 5 |
| fredGray | layoutExporter | FredGrayExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| fcBsi | layoutExporter | FCBSIExporter | no (layout patcher) | fixed | ok | refused | refused | 5 |
| cheeseCutter | named entry | CheeseCutterExporter | yes |  | not measured | not measured | not measured |  |
| sidFactory2 | named entry | SF2Exporter | yes |  | not measured | not measured | not measured |  |
| sidWizard | named entry | SIDWizardExporter | yes |  | not measured | not measured | not measured |  |
| quartetPcm | named entry | QuartetPcmExporter | yes | fixed or variable | ok | refused | refused | 5 |
| ixalance | named entry | IxalanceExporter | yes |  | not measured | not measured | not measured |  |
| cpsycle | named entry | CpsycleExporter | yes |  | not measured | not measured | not measured |  |
| eupmini | named entry | EupminiExporter | yes |  | not measured | not measured | not measured |  |
| jamcracker | named entry | JamCrackerExporter | no (layout patcher) |  | not measured | not measured | not measured |  |
| soundMon | named entry | SoundMonExporter | yes |  | ok | refused | refused | 5 |
| synTracker | named entry | SynTrackerExporter | no (layout patcher) |  | ok | ok | ok | 5 |
| maxTrax | named entry | router / wasm | other module |  | ok | refused | refused | 5 |
| startrekkerAM | named entry | StartrekkerAMExporter | yes |  | ok | ok | ok | 5 |
| fredEditor | named entry | FredEditorExporter | yes | fixed or variable | ok | refused | refused | 5 |
| jxs | named entry | JxsExporter | yes | fixed or variable | ok | ok | ok | 5 |
| dtl | named entry | DtlExporter | yes |  | ok | refused | refused | 5 |
| kdm | named entry | KdmExporter | yes | fixed or variable | not measured (flysong.kdm: KDM needs its instrument bank waves.kwv. Open it together with the song (it s) | not measured (flysong.kdm: KDM needs its instrument bank waves.kwv. Open it together with the song (it s) | not measured (flysong.kdm: KDM needs its instrument bank waves.kwv. Open it together with the song (it s) | 5 |
| buz | named entry | BuzExporter | yes |  | not measured | not measured | not measured |  |
| t0ast | named entry | T0astExporter | yes |  | not measured (Cannot find module '/t0ast/T0astEdit.js' imported from '/Users/spot/Code/DEViLBOX/src/engi) | not measured (Cannot find module '/t0ast/T0astEdit.js' imported from '/Users/spot/Code/DEViLBOX/src/engi) | not measured (Cannot find module '/t0ast/T0astEdit.js' imported from '/Users/spot/Code/DEViLBOX/src/engi) | 5 |
| pt3 | named entry | Pt3Exporter | yes |  | not measured (Cannot find module '/pt3/Pt3Edit.js' imported from '/Users/spot/Code/DEViLBOX/src/engine/p) | not measured (Cannot find module '/pt3/Pt3Edit.js' imported from '/Users/spot/Code/DEViLBOX/src/engine/p) | not measured (Cannot find module '/pt3/Pt3Edit.js' imported from '/Users/spot/Code/DEViLBOX/src/engine/p) | 5 |
| strc | named entry | StrcExporter | yes |  | not measured (unexpected fetch in test: /aylet/Aylet.js) | not measured (unexpected fetch in test: /aylet/Aylet.js) | not measured (unexpected fetch in test: /aylet/Aylet.js) | 5 |
| beRoTracker | named entry | BeRoTrackerExporter | yes |  | not measured (Cannot find module '/berotracker/BeRoTrackerEdit.js' imported from '/Users/spot/Code/DEViL) | not measured (Cannot find module '/berotracker/BeRoTrackerEdit.js' imported from '/Users/spot/Code/DEViL) | not measured (Cannot find module '/berotracker/BeRoTrackerEdit.js' imported from '/Users/spot/Code/DEViL) | 5 |
| proTrekkr | named entry | ProTrekkrExporter | yes |  | ok | ok | ok | 5 |
| piece | named entry | PieceExporter | yes |  | not measured | not measured | not measured |  |
| voices8 | named entry | Voices8Exporter | yes |  | not measured (Cannot find module '/voices8/Voices8Edit.js' imported from '/Users/spot/Code/DEViLBOX/src/) | not measured (Cannot find module '/voices8/Voices8Edit.js' imported from '/Users/spot/Code/DEViLBOX/src/) | not measured (Cannot find module '/voices8/Voices8Edit.js' imported from '/Users/spot/Code/DEViLBOX/src/) | 5 |
| artOfNoise | named entry | ArtOfNoiseExporter | yes | fixed or variable | ok | ok | ok | 5 |
| organya | named entry | OrganyaExporter | yes | fixed or variable | ok | refused | refused | 5 |
| goatTracker | named entry | router / wasm | other module |  | not measured | not measured | not measured |  |
| v2m | named entry | V2MExporter | yes |  | not measured (unexpected fetch in test: /uade/UADE.wasm?v=1798118426546) | not measured (unexpected fetch in test: /uade/UADE.wasm?v=1798118426546) | not measured (unexpected fetch in test: /uade/UADE.wasm?v=1798118426546) | 5 |
| td3 | named entry | TD3PatternExporter | yes |  | not measured | not measured | not measured |  |
| midi | named entry | midiExport | yes |  | not measured | not measured | not measured |  |
| sunvox | named entry | router / wasm | other module |  | not measured | not measured | not measured |  |
| pxtone | named entry | PxtoneExporter | yes |  | not measured (unexpected fetch in test: /pxtone/Pxtone.js) | not measured (unexpected fetch in test: /pxtone/Pxtone.js) | not measured (unexpected fetch in test: /pxtone/Pxtone.js) | 5 |
| piyoPiyo | named entry | PiyoPiyoExporter | yes | fixed or variable | ok | refused | refused | 5 |
| pmd | named entry | PMDExporter | yes | fixed or variable | ok | refused | refused | 5 |
| monotone | named entry | MonotoneExporter | yes | fixed or variable | ok | refused | ok | 5 |
| ansiMusic | named entry | AnsiMusicExporter | yes |  | not measured | not measured | not measured |  |
| sawteeth | named entry | SawteethExporter | yes | fixed or variable | ok | ok | ok | 5 |
| actionamics | named entry | ActionamicsExporter | yes | fixed or variable | ok | refused | ok | 5 |
| activisionPro | named entry | ActivisionProExporter | yes | fixed or variable | ok | refused | refused | 5 |
| midiLoriciel | named entry | MIDILoricielExporter | yes |  | not measured (MIDI Loriciel: no SMPL.<tune> sample bank beside the module) | not measured (MIDI Loriciel: no SMPL.<tune> sample bank beside the module) | not measured (MIDI Loriciel: no SMPL.<tune> sample bank beside the module) | 5 |
| musicMaker | named entry | MusicMakerExporter | yes |  | ok | refused | refused | 5 |
| tfmMusicMaker | named entry | TfmMusicMakerExporter | yes |  | ok | refused | refused | 5 |
| dss | named entry | DSSExporter | yes |  | ok | ok | ok | 5 |
| ned | named entry | NedExporter | yes |  | not measured | not measured | not measured |  |
| fur | named entry | FurnaceModuleExporter | yes |  | not measured | not measured | not measured |  |
| mdx | named entry | layoutPatch | no (layout patcher) |  | ok | refused | refused | 5 |
| chipDumpFur | named entry | FurnaceModuleExporter | yes |  | not measured | not measured | not measured |  |
| furnaceFile | named entry | furnaceInstrumentFiles | yes |  | not measured | not measured | not measured |  |
| furNoWriter | named entry | router / wasm | other module |  | not measured | not measured | not measured |  |
| dtm | named entry | layoutPatch | no (layout patcher) |  | ok | ok | ok | 5 |
| gdmNative | named entry | GDMExporter | yes |  | not measured (unedited export: Cannot find module '/gdm/GdmEdit.js' imported from '/Users/spot/Code/DEVi) | not measured | not measured | 5 |
| rtmNative | named entry | RTMExporter | yes |  | not measured (unedited export: Cannot find module '/rtm/RtmEdit.js' imported from '/Users/spot/Code/DEVi) | not measured | not measured | 5 |
| xrnsNative | named entry | XRNSExporter | yes |  | not measured | not measured | not measured |  |
| psmNative | named entry | PSMExporter | yes |  | not measured (unedited export: Cannot find module '/psm/PsmEdit.js' imported from '/Users/spot/Code/DEVi) | not measured | not measured | 5 |
| amfDsmi | named entry | AMFExporter | yes |  | not measured (unedited export: Cannot find module '/amf/AmfEdit.js' imported from '/Users/spot/Code/DEVi) | not measured | not measured | 5 |
| dbx | named entry | exporters | yes |  | not measured | not measured | not measured |  |
| openMpt | named entry | moduleSampleInstruments | yes |  | not measured | not measured | not measured |  |
| mod | named entry | modExport | yes |  | ok | ok | ok | 5 |
| fc | named entry | FCExporter | no (layout patcher) |  | ok | not measured (no such cell) | not measured (no such cell) | 5 |
| sidMon2 | named entry | SidMon2Exporter | yes |  | ok | refused | refused | 5 |
| pumaTracker | named entry | PumaTrackerExporter | no (format encoder) |  | ok | ok | refused | 5 |
| med | named entry | MEDExporter | no (format encoder) |  | not measured | not measured | not measured |  |
| preTracker | named entry | PreTrackerExporter | yes |  | ok | ok | ok | 5 |
| hively | named entry | HivelyExporter | yes |  | not measured | not measured | not measured |  |
| digiBooster | named entry | DigiBoosterExporter | yes |  | ok | ok | ok | 5 |
| oktalyzer | named entry | OktalyzerExporter | no (format encoder) |  | ok | refused | ok | 5 |
| klystrack | named entry | KlysExporter | yes |  | not measured | not measured | not measured |  |
| inStereo1 | named entry | InStereo1Exporter | yes |  | ok | refused | refused | 5 |
| a2m | named entry | A2mExporter | yes |  | not measured | not measured | not measured |  |
| adPlug | named entry | AdPlugExporter | no (format encoder) |  | not measured (no such cell) | ok | ok | 5 |
| hippel | named entry | HippelCoSoExporter | yes |  | ok | refused | refused | 5 |
| symphoniePro | named entry | SymphonieProExporter | yes |  | ok | ok | ok | 5 |
| jamCracker | fixture only (song map id) | jamcracker | | | ok | ok | refused | 5 |
| octaMED | fixture only (song map id) | med | | | ok | ok | ok | 5 |
| hivelyHVL | fixture only (song map id) | hively | | | ok | ok | ok | 5 |
| hivelyAHX | fixture only (song map id) | hively | | | ok | ok | ok | 5 |
