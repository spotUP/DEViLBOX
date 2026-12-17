---
date: 2026-12-17
topic: UADE heuristic scan grid fallback (withFallback.ts)
status: CustomMade fixed; other formats listed, not changed
---

# Heuristic scan grid fallback

## What it is

`callUADE()` (src/lib/import/parsers/withFallback.ts:124) calls `parseUADEFile`, which, when no native route
answers, builds the grid from UADE's Paula register scan (period/volume/sample pointer per tick) and marks it
`gridEstimated: true` (src/lib/import/formats/UADEParser.ts:1907 MOD-shaped, :2233 UADE-shaped). Those cells are
guessed from audio output, not decoded from the file. `gridOpensInScopeView` (src/lib/tracker/gridOpensInScopeView.ts)
opens such songs in the scope view, but the guessed cells still exist in the song.

## How a native-parsed song lands on it

- `withNativeThenUADE` with `injectUADE: true` (withFallback.ts:270-311): parser throws, returns null, or returns a
  grid `isStubGrid()` calls a stub (0 notes, no `gridUnmatchedReason`/`gridEstimated`, no exporter) -> `callUADE`.
- `withNativeThenUADE` native-pref path (withFallback.ts:313-334): same, plus magic mismatch, plus pref not `native`.
- `withEaglePlayer` (src/lib/import/parsers/withEaglePlayer.ts:81-83): `!song || isStubGrid(song)` -> `callUADE`.
- Direct `callUADE` in AmigaFormatParsers.ts: :433 (QuadraComposer parse fail), :608 / :880 / :1024 (TFMX /
  PumaTracker / IceTracker pref `uade`), :634, :2265 (Paul Shields detect fail).
- UADEParser NATIVE_ROUTES (UADEParser.ts:217, :766-791): route throws or returns null, or a `uadeDeferredCapture`
  song with no notes -> scan.
- Any file with no native parser at all (formatRegistryData.ts entries without `nativeParser`) -> scan.

## Fix pattern (no new mechanism)

The existing honest-notice mechanism is `gridUnmatchedReason` (TrackerSong, typed in src/engine/TrackerReplayer.ts:492):
`isStubGrid` treats it as the parser's own answer, the song opens in the scope view over an empty pattern, UADE plays.
Used already by RobHubbard, FuturePlayer, MusicAssembler, DavidWhittaker, BenDaglish, SunTronic, and others.

CustomMade (fixed 2026-12-17): `parseCustomMadeFile` sets `gridUnmatchedReason` when `decodeCustomMadeGrid` returns
null (tables not found) and for Delitracker Custom (not decoded). Test:
src/lib/import/formats/__tests__/customMadeNoGuessedGrid.test.ts.

## Formats that can land on the scan grid (withNativeThenUADE call sites)

Each row: call site, pref key, parser, mode. `injectUADE` = native parser always runs, a stub/throw/null falls to the
scan. `native-pref` = native only when the pref says so, else the scan by default. Not checked per parser whether it
already sets `gridUnmatchedReason` on its no-grid path; a parser that does is safe (CustomMade now does).

- AmigaFormatParsers.ts:287 pref=deltaMusic2 parser=DeltaMusic2Parser injectUADE
- AmigaFormatParsers.ts:301 pref=fcbsi parser=FCBSIParser injectUADE
- AmigaFormatParsers.ts:322 pref=soundmon parser=SoundMonParser injectUADE
- AmigaFormatParsers.ts:375 pref=fred parser=FredEditorParser injectUADE
- AmigaFormatParsers.ts:398 pref=soundfx parser=SoundFXParser injectUADE
- AmigaFormatParsers.ts:456 pref=sonicArranger parser=SonicArrangerParser injectUADE
- AmigaFormatParsers.ts:466 pref=sonicArrangerSas parser=SpeedyA1SystemParser injectUADE
- AmigaFormatParsers.ts:471 pref=sonicArranger parser=SonicArrangerParser injectUADE
- AmigaFormatParsers.ts:594 pref=robHubbard parser=RobHubbardParser injectUADE
- AmigaFormatParsers.ts:641 pref=mugician parser=DigitalMugicianParser injectUADE
- AmigaFormatParsers.ts:758 pref=soundimages parser=TonyWilliamsParser injectUADE
- AmigaFormatParsers.ts:770 pref=artOfNoise parser=ArtOfNoiseParser injectUADE
- AmigaFormatParsers.ts:808 pref=digitalSymphony parser=DigitalSymphonyParser native-pref
- AmigaFormatParsers.ts:834 pref=graoumfTracker2 parser=GraoumfTracker2Parser injectUADE
- AmigaFormatParsers.ts:869 pref=digiBoosterPro parser=DigiBoosterProParser native-pref
- AmigaFormatParsers.ts:897 pref=synthesis parser=SynthesisParser injectUADE
- AmigaFormatParsers.ts:906 pref=digitalSoundStudio parser=DigitalSoundStudioParser injectUADE
- AmigaFormatParsers.ts:921 pref=musicAssembler parser=MusicAssemblerParser injectUADE
- AmigaFormatParsers.ts:974 pref=benDaglish parser=BenDaglishParser injectUADE
- AmigaFormatParsers.ts:990 pref=imagesMusicSystem parser=IMSParser injectUADE
- AmigaFormatParsers.ts:1000 pref=synthdream parser=SynthDreamParser injectUADE
- AmigaFormatParsers.ts:1013 pref=timfollin parser=TimFollinParser injectUADE
- AmigaFormatParsers.ts:1039 pref=kris parser=KRISParser native-pref
- AmigaFormatParsers.ts:1101 pref=soundControl parser=SoundControlParser injectUADE
- AmigaFormatParsers.ts:1109 pref=soundFactory parser=SoundFactoryParser injectUADE
- AmigaFormatParsers.ts:1122 pref=actionamics parser=ActionamicsParser injectUADE
- AmigaFormatParsers.ts:1131 pref=activisionPro parser=ActivisionProParser injectUADE
- AmigaFormatParsers.ts:1139 pref=ronKlaren parser=RonKlarenParser injectUADE
- AmigaFormatParsers.ts:1475 pref=ufo parser=UFOParser injectUADE
- AmigaFormatParsers.ts:1619 pref=magneticFieldsPacker parser=MFPParser injectUADE
- AmigaFormatParsers.ts:1631 pref=deltaMusic1 parser=DeltaMusic1Parser injectUADE
- AmigaFormatParsers.ts:1648 pref=richardJoseph parser=RichardJosephParser injectUADE
- AmigaFormatParsers.ts:1677 pref=speedySystem parser=SpeedySystemParser injectUADE
- AmigaFormatParsers.ts:1706 pref=daveLowe parser=DaveLoweParser injectUADE
- AmigaFormatParsers.ts:1719 pref=lme parser=LMEParser injectUADE
- AmigaFormatParsers.ts:1732 pref=mikeDavies parser=MikeDaviesParser injectUADE
- AmigaFormatParsers.ts:1743 pref=medley parser=MedleyParser injectUADE
- AmigaFormatParsers.ts:1761 pref=markCooksey parser=MarkCookseyParser injectUADE
- AmigaFormatParsers.ts:1770 pref=jeroenTel parser=JeroenTelParser injectUADE
- AmigaFormatParsers.ts:1788 pref=quartet parser=QuartetParser injectUADE
- AmigaFormatParsers.ts:1800 pref=soundMaster parser=SoundMasterParser injectUADE
- AmigaFormatParsers.ts:1821 pref=zoundMonitor parser=ZoundMonitorParser injectUADE
- AmigaFormatParsers.ts:1837 pref=futurePlayer parser=FuturePlayerParser injectUADE
- AmigaFormatParsers.ts:1845 pref=tcbTracker parser=TCBTrackerParser injectUADE
- AmigaFormatParsers.ts:1861 pref=jasonPage parser=JasonPageParser injectUADE
- AmigaFormatParsers.ts:1876 pref=majortom parser=MajorTomParser injectUADE
- AmigaFormatParsers.ts:1888 pref=tme parser=TMEParser injectUADE
- AmigaFormatParsers.ts:1900 pref=infogrames parser=InfogramesParser injectUADE
- AmigaFormatParsers.ts:1912 pref=psa parser=PSAParser injectUADE
- AmigaFormatParsers.ts:1924 pref=mmdc parser=MMDCParser injectUADE
- AmigaFormatParsers.ts:1945 pref=timeTracker parser=TimeTrackerParser injectUADE
- AmigaFormatParsers.ts:1957 pref=krisHatlelid parser=KrisHatlelidParser injectUADE
- AmigaFormatParsers.ts:1969 pref=cinemaware parser=CinemawareParser injectUADE
- AmigaFormatParsers.ts:1982 pref=novoTradePacker parser=NovoTradePackerParser injectUADE
- AmigaFormatParsers.ts:1993 pref=alcatrazPacker parser=AlcatrazPackerParser injectUADE
- AmigaFormatParsers.ts:2015 pref=tomyTracker parser=TomyTrackerParser injectUADE
- AmigaFormatParsers.ts:2024 pref=fashionTracker parser=FashionTrackerParser injectUADE
- AmigaFormatParsers.ts:2035 pref=multiMediaSound parser=MultiMediaSoundParser injectUADE
- AmigaFormatParsers.ts:2049 pref=seanConran parser=SeanConranParser injectUADE
- AmigaFormatParsers.ts:2063 pref=thomasHermann parser=ThomasHermannParser injectUADE
- AmigaFormatParsers.ts:2086 pref=krisHatlelid parser=KrisHatlelidParser injectUADE
- AmigaFormatParsers.ts:2095 pref=ntsp parser=NTSPParser injectUADE
- AmigaFormatParsers.ts:2114 pref=moshPacker parser=MoshPackerParser injectUADE
- AmigaFormatParsers.ts:2123 pref=mugician parser=DigitalMugicianParser injectUADE
- AmigaFormatParsers.ts:2130 pref=mugician parser=DigitalMugicianParser injectUADE
- AmigaFormatParsers.ts:2149 pref=jankoMrsicFlogel parser=JankoMrsicFlogelParser injectUADE
- AmigaFormatParsers.ts:2167 pref=soundPlayer parser=SoundPlayerParser injectUADE
- AmigaFormatParsers.ts:2175 pref=nickPellingPacker parser=NickPellingPackerParser injectUADE
- AmigaFormatParsers.ts:2183 pref=peterVerswyvelenPacker parser=PeterVerswyvelenPackerParser injectUADE
- AmigaFormatParsers.ts:2202 pref=steveBarrett parser=SteveBarrettParser injectUADE
- AmigaFormatParsers.ts:2224 pref=desire parser=DesireParser injectUADE
- AmigaFormatParsers.ts:2247 pref=martinWalker parser=MartinWalkerParser injectUADE
- AmigaFormatParsers.ts:2272 pref=paulRobotham parser=PaulRobothamParser injectUADE
- AmigaFormatParsers.ts:2281 pref=pierreAdane parser=PierreAdaneParser injectUADE
- AmigaFormatParsers.ts:2302 pref=andrewParton parser=AndrewPartonParser injectUADE
- AmigaFormatParsers.ts:2311 pref=customMade parser=CustomMadeParser injectUADE
- AmigaFormatParsers.ts:2333 pref=digitalSonixChrome parser=DigitalSonixChromeParser injectUADE
- AmigaFormatParsers.ts:2345 pref=jesperOlsen parser=JesperOlsenParser injectUADE
- AmigaFormatParsers.ts:2354 pref=kimChristensen parser=KimChristensenParser injectUADE
- AmigaFormatParsers.ts:2365 pref=ashleyHogg parser=AshleyHoggParser injectUADE
- AmigaFormatParsers.ts:2373 pref=adpcmMono parser=ADPCMmonoParser injectUADE
- AmigaFormatParsers.ts:2381 pref=janneSalmijarvi parser=JanneSalmijarviParser injectUADE
- AmigaFormatParsers.ts:2395 pref=jochenHippel7V parser=JochenHippel7VParser native-pref
- AmigaFormatParsers.ts:2405 pref=jochenHippelST parser=JochenHippelSTParser injectUADE
- AmigaFormatParsers.ts:2417 pref=mcmd parser=MCMDParser injectUADE
- AmigaFormatParsers.ts:2512 pref=maximumEffect parser=MaximumEffectParser injectUADE
- AmigaFormatParsers.ts:2529 pref=midiLoriciel parser=MIDILoricielParser injectUADE
- AmigaFormatParsers.ts:2537 pref=onEscapee parser=OnEscapeeParser injectUADE
- AmigaFormatParsers.ts:2545 pref=paulTonge parser=PaulTongeParser injectUADE
- AmigaFormatParsers.ts:2559 pref=robHubbard parser=RobHubbardParser injectUADE
- AmigaFormatParsers.ts:2570 pref=amcomposer parser=AmComposerParser injectUADE
- AmigaFormatParsers.ts:2580 pref=dirkbialluch parser=DirkBialluchParser injectUADE
- AmigaFormatParsers.ts:2598 pref=soprol parser=SoundProgrammingLanguageParser injectUADE
- AmigaFormatParsers.ts:2609 pref=thePlayer40 parser=ThePlayer40Parser injectUADE
- AmigaFormatParsers.ts:2618 pref=riffRaff parser=RiffRaffParser injectUADE
- AmigaFormatParsers.ts:2630 pref=howieDavies parser=HowieDaviesParser injectUADE
- AmigaFormatParsers.ts:2649 pref=seanConnolly parser=SeanConnollyParser injectUADE
- AmigaFormatParsers.ts:2679 pref=dynamicsynthesizer parser=DynamicSynthesizerParser injectUADE
- AmigaFormatParsers.ts:2690 pref=voodoo parser=VoodooSupremeSynthesizerParser injectUADE
- AmigaFormatParsers.ts:2707 pref=markII parser=MarkIIParser injectUADE
- AmigaFormatParsers.ts:2718 pref=scumm parser=SCUMMParser injectUADE
- AmigaFormatParsers.ts:2729 pref=aProSys parser=AProSysParser injectUADE
- AmigaFormatParsers.ts:2739 pref=silmarils parser=SilmarilsParser injectUADE
- AmigaFormatParsers.ts:2787 pref=suntronic parser=SunTronicParser injectUADE
- AmigaFormatParsers.ts:2802 pref=mugician parser=DigitalMugicianParser injectUADE
- AmigaFormatParsers.ts:2808 pref=mugician parser=DigitalMugicianParser injectUADE
- AmigaFormatParsers.ts:2815 pref=jochenHippelST parser=JochenHippelSTParser injectUADE
- AmigaFormatParsers.ts:2825 pref=specialFX parser=SpecialFXParser injectUADE
- AmigaFormatParsers.ts:2836 pref=synthPack parser=SynthPackParser injectUADE
- AmigaFormatParsers.ts:2846 pref=fredGray parser=FredGrayParser injectUADE
- AmigaFormatParsers.ts:2860 pref=jasonBrooke parser=JasonBrookeParser injectUADE
- AmigaFormatParsers.ts:2870 pref=laxity parser=LaxityParser injectUADE
- AmigaFormatParsers.ts:2882 pref=earAche parser=EarAcheParser injectUADE
- AmigaFormatParsers.ts:2907 pref=musicMaker4V parser=MusicMakerParser (parseMusicMaker4VFile) injectUADE
- AmigaFormatParsers.ts:2922 pref=musicMaker8V parser=MusicMakerParser (parseMusicMaker8VFile) injectUADE
- AmigaFormatParsers.ts:2995 pref=maniacsOfNoise parser=ManiacsOfNoiseParser injectUADE
- AmigaFormatParsers.ts:3079 pref=glueMonParser parser=glueMonParser injectUADE
- AmigaFormatParsers.ts:3088 pref=davidHanney parser=DavidHanneyParser injectUADE
- AmigaFormatParsers.ts:3100 pref=ems parser=EMSParser injectUADE
- AmigaFormatParsers.ts:3113 pref=artAndMagic parser=ArtAndMagicParser injectUADE
- AmigaFormatParsers.ts:3121 pref=forgottenWorlds parser=ForgottenWorldsParser injectUADE

## Result 2026-12-18: the scan grid keeps no guessed cells (agent afedebe4)

Root fix at the one producer. `gridEstimated: true` is set only in UADEParser's module-private `buildEnhancedSong`
and `buildClassicSong`. Every builder exit of `parseUADEFile` (FORCE_CLASSIC_FORMATS, FORCE_CLASSIC_PREFIXES,
SYNTHESIS_FORMATS, unusable-samples classic, enhanced, final classic fallback) returns through `injectSubsongs`
(UADEParser.ts:209). There, `dropScanCells` empties every cell and sets `gridUnmatchedReason = SCAN_GRID_REASON`.
Pattern order and lengths stay for the row clock. The scanned samples stay as instruments. UADE plays the file
unchanged (`uadeEditableFileData`). The song opens in the scope view (`gridOpensInScopeView`).

Two other guessed-grid producers are deleted:
- `reconstructClassicPatterns` (UADEPatternReconstructor.ts), which rebuilt classic grids from CIA tick snapshots.
- UADEEngine's deferred live capture (`uadeDeferredCapture`). After 15 s of play it overwrote store patterns with
  reconstructed notes, including on the hybrid native routes (BeathovenSynthesizer, RiffRaff, HowieDavies,
  KrisHatlelid).

Count method: every path below reaches the scan grid only by calling `parseUADEFile`. Checked twice.
(1) Call graph: withFallback `callUADE`, `withEaglePlayer`, direct `callUADE`, UADEPrefixParsers, NATIVE_ROUTES miss.
(2) Producer structure: the builders are not exported, and all 6 builder returns go through `injectSubsongs`.
Before: all 127 listed paths (121 withNativeThenUADE sites, plus withEaglePlayer, 5 direct callUADE groups,
NATIVE_ROUTES, and formats with no native parser) could show scan notes on a parser throw, null or stub.
After: 0 paths produce scan notes.

| Path | Reached scan grid before | After | Evidence | Fixed in |
|------|--------------------------|-------|----------|----------|
| withNativeThenUADE injectUADE sites (all rows above, musicMaker4V/8V included) | yes, on throw / null / isStubGrid | no | withFallback.ts:270-311 -> callUADE -> parseUADEFile -> injectSubsongs | dropScanCells commit (ledger row afedebe4) |
| withNativeThenUADE native-pref sites (digitalSymphony, digiBoosterPro, others) | yes, by default pref and on failure | no | withFallback.ts:313-334 -> callUADE | same |
| withEaglePlayer | yes, on !song or isStubGrid | no | withEaglePlayer.ts:81-83 -> callUADE | same |
| Direct callUADE (QuadraComposer, TFMX/PumaTracker/IceTracker pref uade, Paul Shields) | yes | no | AmigaFormatParsers.ts direct callUADE sites | same |
| UADEParser NATIVE_ROUTES miss / uadeDeferredCapture with no notes | yes, plus live capture overwrite after 15 s | no | UADEParser.ts hybrid routes comment; UADEEngine deferred-capture block removed | same |
| Formats with no native parser (UADE-only) | yes, always | no (empty grid + notice) | formatRegistryData entries without nativeParser -> parseUADEFile | same |

Tests: src/engine/uade/__tests__/scanGridHoldsNoGuessedNotes.test.ts (anthrox.fc: 0 cells, reason set, samples kept),
src/engine/uade/__tests__/delitrackerCustomGridFromScan.test.ts (skyfox2.cus: 0 notes, playback after import equals a
clean load).
