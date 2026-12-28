/**
 * Where every registry format's pattern grid comes from (G11, 2026-10-07).
 *
 * One table, one source of truth: src/engine/__tests__/gridProvenanceGuard.test.ts
 * walks FORMAT_REGISTRY and fails when a key is missing here, so a new parser
 * cannot ship an unlisted grid. Parser tests may import it too.
 *
 *  DIRECT         the parser decodes a stored pattern format (or hands it to libopenmpt).
 *  WALK           the grid is the replayer's own walk, held to an oracle by `oracleTest`.
 *  RECONSTRUCTED  a static guesser, heuristic track walker, UADE scan or stub grid that
 *                 falls to the scan. Needs a plan unit in
 *                 thoughts/shared/plans/2026-10-07-grid-from-replayer-walk.md.
 *  SCOPE          no grid by design (register log, player program): the scope view.
 *
 * Evidence per format (file:line, oracle, verdict):
 * thoughts/shared/research/2026-10-07_reconstructed-grids-audit.md
 *
 * Moving a format to WALK: add the oracle test, then move the key here. Moving
 * one to DIRECT/WALK from RECONSTRUCTED does not need the plan unit any more,
 * but tick the unit in the plan in the same commit.
 */

export type GridSource = 'DIRECT' | 'WALK' | 'RECONSTRUCTED' | 'SCOPE';

export interface GridProvenance {
  source: GridSource;
  /** WALK: repo-relative path of the test that holds the grid to the oracle. */
  oracleTest?: string;
  /** RECONSTRUCTED: plan unit id (U<n>, W2-<x> or G11-<key>) defined in the plan file. */
  planUnit?: string;
  /** SCOPE: why there is no grid. */
  reason?: string;
  /**
   * Owner's definition of fully editable (G16): export to the native format, load it again, it sounds
   * the same; edit a note, export, load, the edit is heard and nothing else moved. Held by
   * nativeExportReloadSoundsTheSame.test.ts for every key in EXPORT_ROUND_TRIP; absent = not yet under
   * the round trip (every unit must bring its format under it, plan bar item 9).
   */
  exportRoundTrip?: ExportRoundTrip;
  /** G19: a grid edit is heard on the next play (liveEditHeard.test.ts). */
  liveEdit?: LiveEditStatus;
  /** G24: a grid edit is heard while the song plays (liveEditHeard.test.ts, second table). */
  liveWhilePlaying?: LiveEditStatus;
}

export type ExportRoundTrip = 'pass' | 'fail' | 'n/a';

/**
 * Per-format status of the native export round trip (src/engine/__tests__/nativeExportReloadSoundsTheSame.test.ts,
 * which fails when a row here disagrees with its KNOWN defects). 'fail' rows name their plan unit there.
 */
export const EXPORT_ROUND_TRIP: Record<string, ExportRoundTrip> = {
  eupmini: 'pass',
  jochenHippel7V: 'pass',
  davidWhittaker: 'pass',
  robHubbard: 'pass',
  benDaglish: 'pass',
  jochenHippelST: 'pass',
  suntronic: 'fail',
  activisionPro: 'pass',
  fred: 'pass',
  actionamics: 'pass',
  soundMaster: 'pass',
  digitalSonixChrome: 'pass',
  sidmon1: 'pass',
  dynamicSynthesizer: 'pass',
  riffRaff: 'pass',
  mcmd: 'pass',
  wallyBeben: 'pass',
  richardJoseph: 'pass',
  fashionTracker: 'pass',
  davidHanney: 'pass',
  ems: 'pass',
  emsv6: 'pass',
  howieDavies: 'pass',
  soundProgrammingLanguage: 'pass',
  timFollin: 'pass',
  fc: 'pass',
  sidmon2: 'pass',
  soundmon: 'pass',
  deltaMusic1: 'pass',
  deltaMusic2: 'pass',
  digitalSoundStudio: 'pass',
  faceTheMusic: 'pass',
  futurePlayer: 'pass',
  hippelCoso: 'pass',
  hvl: 'pass',
  inStereo2: 'pass',
  jamcracker: 'pass',
  artOfNoise: 'pass',
  maxTrax: 'pass',
  musicAssembler: 'pass',
  okt: 'pass',
  pumaTracker: 'pass',
  quadraComposer: 'pass',
  soundControl: 'pass',
  sonicArranger: 'pass',
  synthDream: 'pass',
  tonyWilliams: 'pass',
  beathoven: 'pass',
  synthesis: 'pass',
  tcbTracker: 'pass',
  tfmMusicMaker: 'pass',
  tfmx: 'pass',
  daveLowe: 'pass',
  soundPlayer: 'pass',
  customMade: 'pass',
  markCooksey: 'pass',
  scumm: 'pass',
  tme: 'pass',
  desire: 'pass',
  paulRobotham: 'pass',
  psa: 'pass',
  tomyTracker: 'pass',
  gluemon: 'pass',
  thomasHermann: 'pass',
  musicMaker: 'pass',
  musicMaker4V: 'pass',
  musicMaker8V: 'pass',
  seanConnolly: 'pass',
  markII: 'pass',
  mikeDavies: 'pass',
  ashleyHogg: 'pass',
  pmd: 'pass',
  jasonPage: 'pass',
  '669': 'pass',
  inStereoAmbiguous: 'pass',
  jxs: 'pass',
  kdm: 'pass',
  t0ast: 'pass',
  med: 'pass',
  organya: 'pass',
  piyoPiyo: 'pass',
  amf: 'pass',
  psm: 'pass',
  digi: 'pass',
  composer667: 'pass',
  stp: 'pass',
  unic: 'pass',
  ptm: 'pass',
  xm: 'pass',
  mod: 'pass',
  dtm: 'pass',
  fur: 'fail',
  it: 'pass',
  s3m: 'pass',
  cheesecutter: 'n/a',
  far: 'n/a',
  gdm: 'n/a',
  mdl: 'n/a',
  mtm: 'n/a',
  plm: 'n/a',
  rtm: 'n/a',
  stm: 'n/a',
  stx: 'n/a',
  ult: 'n/a',
  sidFactory2: 'n/a',
};

/**
 * G19: is a grid edit heard on the next play? 'pass' = the module the engine is loaded with carries
 * the edit (and, where UADE can play it, its Paula stream moves); 'fail' = it does not (the row names its
 * plan unit in liveEditHeard.test.ts); 'n/a' = the TypeScript scheduler plays the grid itself. A key absent
 * from this table has no corpus song in the table run. Measured by src/engine/__tests__/liveEditHeard.test.ts.
 */
export type LiveEditStatus = 'pass' | 'fail' | 'n/a';
export const LIVE_EDIT: Record<string, LiveEditStatus> = {
  // replayerSongSwap.test.ts: the edited module the next play loads sounds different in the real worklet.
  mdx: 'pass',
  sawteeth: 'pass',
  stoneTracker: 'pass',
  // amigaHybridEngine.test.ts: the real worklet plays the edited file on, over the playing one.
  amigaHybrid: 'pass',
  // ayStructured (ZXAY STRC): strcEditHeard.test.ts, the register log of the real player.
  ayStructured: 'pass',
  // OpenMPT-soundlib imports, measured 2026-11-25 (liveEditHeard.test.ts): chip-ram replayers hear the edit,
  // 'pass' rows below that have no chip-ram replayer play in libopenmpt from the serialized edit; 'n/a' rows play on the TypeScript scheduler.
  soundfx: 'pass',
  graoumfTracker2: 'pass',
  gameMusicCreator: 'pass',
  digitalSymphony: 'pass',
  symphoniePro: 'pass',
  digiBoosterPro: 'pass',
  ams: 'pass',
  // ProTrekkr / NoiseTrekker grid WASM, measured 2026-12-13 (liveEditHeard.test.ts, noisetrekker-2/money.ntk).
  protrekkr: 'pass',
  // ToneEngine-group imports, measured 2026-11-25 (liveEditHeard.test.ts).
  iffSmus: 'pass',
  steveTurner: 'pass',
  imagoOrpheus: 'pass',
  madTracker2: 'pass',
  pxtone: 'pass',
  piece: 'pass',
  beRoTracker: 'pass',
  // t0ast: measured 2026-11-26 by t0astLiveEditHeard.test.ts (popcorn, order 1: live poke = poke before play, heard from its row on).
  t0ast: 'pass',
  // goatTracker: measured 2026-11-26 by goatTrackerLiveEditHeard.test.ts (GTUltra worklet).
  goatTracker: 'pass',
  pt3: 'pass',
  silmarils: 'pass',
  forgottenWorlds: 'pass',
  majortom: 'pass',
  '669': 'pass',
  actionamics: 'pass',
  activisionPro: 'pass',
  amf: 'pass',
  benDaglish: 'pass',
  cheesecutter: 'n/a',
  composer667: 'pass',
  customMade: 'pass',
  daveLowe: 'pass',
  speedySystem: 'pass',
  sonicArrangerSas: 'pass',
  davidWhittaker: 'pass',
  deltaMusic1: 'pass',
  deltaMusic2: 'pass',
  digi: 'pass',
  digitalSonixChrome: 'pass',
  digitalSoundStudio: 'pass',
  dtm: 'pass',
  faceTheMusic: 'pass',
  far: 'pass',
  fc: 'pass',
  fred: 'pass',
  fur: 'n/a',
  futurePlayer: 'pass',
  gdm: 'pass',
  hippelCoso: 'pass',
  hvl: 'pass',
  inStereo2: 'pass',
  inStereoAmbiguous: 'pass',
  it: 'pass',
  jamcracker: 'pass',
  jochenHippel7V: 'pass',
  jochenHippelST: 'pass',
  jxs: 'pass',
  kdm: 'pass',
  artOfNoise: 'pass',
  organya: 'pass',
  piyoPiyo: 'pass',
  maxTrax: 'pass',
  mdl: 'pass',
  med: 'n/a',
  // .mmdc resolves to MMDC since d15a626ab1 (was 'med'): measured on captain planet - 1.mmdc, 2026-12-02
  mmdc: 'pass',
  easyTrax: 'pass',
  mod: 'pass',
  mtm: 'pass',
  musicAssembler: 'pass',
  okt: 'pass',
  plm: 'pass',
  psm: 'pass',
  ptm: 'pass',
  pumaTracker: 'pass',
  quadraComposer: 'pass',
  quartet: 'pass',
  robHubbard: 'pass',
  rtm: 'pass',
  s3m: 'pass',
  sidFactory2: 'n/a',
  sidmon1: 'pass',
  sidmon2: 'pass',
  soundControl: 'pass',
  soundMaster: 'pass',
  soundPlayer: 'pass',
  soundmon: 'pass',
  mugician: 'pass',
  ixalance: 'pass',
  cpsycle: 'pass',
  eupmini: 'pass',
  sonicArranger: 'pass',
  stm: 'pass',
  stp: 'pass',
  stx: 'pass',
  suntronic: 'pass',
  preTracker: 'pass',
  thePlayer40: 'pass',
  soundFactory: 'pass',
  ronKlaren: 'pass',
  synthDream: 'pass',
  timFollin: 'pass',
  tonyWilliams: 'pass',
  beathoven: 'pass',
  soundProgrammingLanguage: 'pass',
  dynamicSynthesizer: 'pass',
  riffRaff: 'pass',
  mcmd: 'pass',
  wallyBeben: 'pass',
  richardJoseph: 'pass',
  fashionTracker: 'pass',
  davidHanney: 'pass',
  ems: 'pass',
  howieDavies: 'pass',
  synthesis: 'pass',
  tcbTracker: 'pass',
  tfmMusicMaker: 'pass',
  tfmx: 'pass',
  ult: 'pass',
  unic: 'pass',
  xm: 'pass',
  // fmTracker, cdfm67: libopenmpt plays them, measured 2026-12-13.
  fmTracker: 'pass',
  cdfm67: 'pass',
  // Anders 0land, measured 2026-11-26: the edit swaps into the Nuade engine.
  anders0land: 'pass',
  // amComposer, dirkBialluch: measured 2026-12-10 (liveEditHeard.test.ts), the edited module swaps into the Nuade engine.
  amComposer: 'pass',
  dirkBialluch: 'pass',
  // sidWizard: the edit reaches the PSID that plays (sidWizardEditReachesPsid.test.ts).
  sidWizard: 'pass',
  // fcBsi: measured 2026-12-13 (liveEditHeard.test.ts), the edit is poked into the module UADE plays.
  fcBsi: 'pass',
  // dtl (Drum Traker): the parser makes an XM-class song that the TypeScript scheduler plays from the grid.
  dtl: 'n/a',
  // Moved from RECONSTRUCTED to WALK; measured 2026-12-21 (liveEditHeard.test.ts).
  lme: 'pass',
  fredGray: 'pass',
  aProSys: 'pass',
  maximumEffect: 'pass',
  steveBarrett: 'pass',
  specialFX: 'pass',
  jasonBrooke: 'pass',
  earAche: 'pass',
  paulShields: 'pass',
  infogrames: 'pass',
  coreDesign: 'pass',
  pierreAdane: 'pass',
  synthPack: 'pass',
  seanConran: 'pass',
  maniacsOfNoise: 'pass',
  medley: 'pass',
  desire: 'pass',
  paulRobotham: 'pass',
  paulSummers: 'pass',
  markCooksey: 'pass',
  scumm: 'pass',
  tme: 'pass',
  psa: 'pass',
  tomyTracker: 'pass',
  gluemon: 'pass',
  thomasHermann: 'pass',
  musicMaker: 'pass',
  musicMaker4V: 'pass',
  musicMaker8V: 'pass',
  jasonPage: 'pass',
  seanConnolly: 'pass',
  markII: 'pass',
  mikeDavies: 'pass',
  ashleyHogg: 'pass',
  pmd: 'pass',
};

/**
 * G24: is a grid edit heard WHILE the song plays (the next time the player reaches the row, no restart)?
 * Measured by the second table of liveEditHeard.test.ts: UADE plays the module, the edit goes through
 * sendCellEditsToEngine into chip RAM between two render chunks, and the Paula stream after it equals the
 * stream of the edited module played from the start. 'n/a' = the TypeScript scheduler plays the grid.
 * A key absent here is not measurable in node (a worklet engine, or no corpus song); LIVE_WHILE_PLAYING_WHY
 * names the reason a row is 'fail' or absent.
 */
export const LIVE_WHILE_PLAYING: Record<string, LiveEditStatus> = {
  // ayStructured (ZXAY STRC): strcLiveSwap.test.ts, the aylet worklet runs the edited file up to the frame played and swaps it in.
  ayStructured: 'pass',
  // davidWhittaker: a native worklet engine, measured by davidWhittakerLiveSwap.test.ts (the real worklet and WASM, the store's own route).
  davidWhittaker: 'pass',
  // benDaglish: likewise, benDaglishLiveSwap.test.ts (note edits; the exporter writes no other BD edit).
  benDaglish: 'pass',
  digitalSonixChrome: 'pass',
  // hvl: hivelyLiveEdit.test.ts - the view's edit writes the step into the running tune (hively_set_track_step), no module swap.
  hvl: 'pass',
  // futurePlayer: futurePlayerLiveSwap.test.ts - the worklet reloads the edited module and renders silently to the frame played.
  futurePlayer: 'pass',
  // artOfNoise: artOfNoiseLiveSwap.test.ts - the worklet's replaceModule loads the edited module and renders silently to the frame played.
  artOfNoise: 'pass',
  jochenHippelST: 'pass',
  // hippelCoso: plays on nuade; nuadeEditsAreHeard.test.ts (hippel case: voice 4 +2 semitones from the edited row, 6.88 s).
  hippelCoso: 'pass',
  // digitalSoundStudio, faceTheMusic: route 'grid-cell', the engine's setCell writes the cell into the playing replayer
  // (digitalSoundStudioLiveSwap, faceTheMusicLiveSwap .test.ts: the real worklet and WASM, sample for sample).
  digitalSoundStudio: 'pass',
  // faceTheMusic: rock.ftm is in EXPECTED_NO_RIG, so its G16 rig sound check is unverified; this measurement is the worklet's own.
  faceTheMusic: 'pass',
  // med (MMD3): libopenmpt hot reload of the patched module, measured by libopenmpt/__tests__/medModuleLiveEditHeard.test.ts against the same reload of the unchanged bytes.
  med: 'pass',
  // easyTrax (.etx): the same route and measurement, libopenmpt/__tests__/easyTraxLiveEditHeard.test.ts (rave.etx, a +2 semitone cell heard from 3.1 s); grid = stored bytes per easyTraxRoundTrip.test.ts.
  easyTrax: 'pass',
  // musicAssembler, pumaTracker, sidmon2: the same measurement (musicAssemblerLiveSwap, pumaTrackerLiveSwap, sidMon2LiveSwap .test.ts).
  musicAssembler: 'pass',
  pumaTracker: 'pass',
  robHubbard: 'pass',
  sidmon2: 'pass',
  soundControl: 'pass',
  soundMaster: 'pass',
  suntronic: 'fail',
  tcbTracker: 'pass',
  // eupmini, musicMaker, soundfx, gameMusicCreator, soundFactory: replayerSongSwap.test.ts (the real
  // worklet and WASM, sample for sample with the edited module played from the start).
  eupmini: 'pass',
  musicMaker: 'pass',
  soundfx: 'pass',
  gameMusicCreator: 'pass',
  soundFactory: 'pass',
  // tfmx: tfmxLiveSwap.test.ts - the worklet reloads the module and seeks to the time played; the position is kept to ~30 ms
  // (envelope-correlated with the edited module played from the start), not sample for sample.
  tfmx: 'pass',
  // replayerSongSwap.test.ts and pmdLiveSwap.test.ts: the real worklet catches the edited song up beside the playing one.
  mdx: 'pass',
  tfmMusicMaker: 'pass',
  sawteeth: 'pass',
  stoneTracker: 'pass',
  // amigaHybridEngine.test.ts: the real worklet plays the edited file on, over the playing one.
  amigaHybrid: 'pass',
  pmd: 'pass',
  // steveTurner: replayerSongSwap.test.ts - its own replayer plays the edited module on. AdPlug songs are measured there too (no G19 rows).
  steveTurner: 'pass',
};

/** Why a LIVE_WHILE_PLAYING row is 'fail', and why the other formats are not in the table (G24). */
export const LIVE_WHILE_PLAYING_WHY: Record<string, string> = {
  suntronic: 'the exported bytes are found in chip RAM (image at 0x20000, 0x100 records 0x2a000) and written there, but the stream does not move: the player reads a converted copy, not the file image',
  digi: 'UADE refuses the file (DigiBooster plays through the native engine only)',
  pt3: 'not a G19 row (liveEditHeard runs UADE); note edits poke the running Bulba player module in aylet memory and patch the saved module, measured by pt3LiveEditLands.test.ts (D-Juice Plaintive, row 1 ch 0: 47 -> 52 heard as AY tone period). Instrument/volume/effect columns and notes on empty lines are not routed',
  mmdc: 'not a G19 row (direct grid, mmdcGridMatchesPlayer.test.ts); plays on nuade by engine swap, edit heard while playing measured by nuadeEditsAreHeard.test.ts (mmdc case: voice 2 +2 semitones from the edited row, 1.55 s)',
  cpsycle: 'the cell goes into the running player (psycleTempoAndSampleRate.test.ts, measured on a tempo command); the sound of a note edit is not measured: both corpus songs (acidate, 8bit05) render silence in the WASM player, which has no native Windows plugins',
};

/** Why a LIVE_EDIT row is 'fail' (plan unit in thoughts/shared/plans/2026-10-06-fix-all-open.md, G19). */
export const LIVE_EDIT_WHY: Record<string, string> = {
};

/**
 * G5: a note put on an EMPTY row reaches the exported module (it reloads with that note in that cell).
 * 'fail' = the module has no byte for it: the grid refuses the note with a notice (emptyRowRefusal.ts).
 * 'some' = only the empty rows that hold a stored byte take one; the others are refused the same way.
 */
export type AddOnEmptyRow = 'pass' | 'some' | 'fail' | 'n/a';
export const ADD_ON_EMPTY_ROW: Record<string, AddOnEmptyRow> = {
  // amigaHybridEngine.test.ts: the note is in the saved file and in the sound of the playing song.
  amigaHybrid: 'pass',
  // ayStructured (ZXAY STRC): strcEditHeard.test.ts, the register log of the real player.
  ayStructured: 'pass',
  // OpenMPT-soundlib imports, measured 2026-11-25 (liveEditHeard.test.ts): chip-ram replayers hear the edit,
  // 'pass' rows below that have no chip-ram replayer play in libopenmpt from the serialized edit; 'n/a' rows play on the TypeScript scheduler.
  soundfx: 'pass',
  graoumfTracker2: 'pass',
  gameMusicCreator: 'pass',
  digitalSymphony: 'pass',
  symphoniePro: 'pass',
  digiBoosterPro: 'pass',
  ams: 'pass',
  // ProTrekkr / NoiseTrekker grid WASM, measured 2026-12-13 (liveEditHeard.test.ts, noisetrekker-2/money.ntk).
  protrekkr: 'pass',
  // ToneEngine-group imports, measured 2026-11-25 (liveEditHeard.test.ts).
  iffSmus: 'pass',
  steveTurner: 'pass',
  imagoOrpheus: 'pass',
  madTracker2: 'pass',
  pxtone: 'pass',
  // t0ast: a note on an empty cell is heard live from its row on and reloads from T0astExporter's file (t0astLiveEditHeard.test.ts).
  t0ast: 'pass',
  // goatTracker: a note on an empty row is heard live (goatTrackerLiveEditHeard.test.ts).
  goatTracker: 'pass',
  silmarils: 'pass',
  forgottenWorlds: 'pass',
  majortom: 'pass',
  artOfNoise: 'pass',
  '669': 'pass',
  actionamics: 'pass',
  // activisionPro: a note on a blank row is cut into the covering rest or held-note event (activisionProGrid.ts).
  activisionPro: 'pass',
  amf: 'pass',
  // benDaglish: a note on a held row splits the covering note or rest command; the longer track moves to the file end (benDaglishEdits.ts).
  benDaglish: 'pass',
  cheesecutter: 'n/a',
  composer667: 'pass',
  // customMade: a note edit patches the track byte of an existing note (layoutPatch); a note on a blank row cuts the covering held note and the track moves to the file end (insertCustomMadeNote).
  customMade: 'pass',
  daveLowe: 'pass',
  // speedySystem: a note on an empty row makes the voice's event stream longer; a stream that outgrows its slot moves to the file end (SpeedySystemExporter.ts).
  speedySystem: 'pass',
  // sonicArrangerSas: an empty cell holds note 0; the typed note is written into it (SpeedyA1Exporter.ts).
  sonicArrangerSas: 'pass',
  davidWhittaker: 'pass',
  deltaMusic1: 'pass',
  deltaMusic2: 'pass',
  digi: 'pass',
  digitalSonixChrome: 'pass',
  digitalSoundStudio: 'pass',
  dtm: 'pass',
  faceTheMusic: 'pass',
  far: 'pass',
  fc: 'pass',
  fred: 'pass',
  fur: 'n/a',
  futurePlayer: 'pass',
  gdm: 'pass',
  hippelCoso: 'pass',
  hvl: 'pass',
  inStereo2: 'pass',
  inStereoAmbiguous: 'pass',
  it: 'pass',
  jamcracker: 'pass',
  jochenHippel7V: 'pass',
  jochenHippelST: 'pass',
  jxs: 'pass',
  kdm: 'pass', // a note on an empty cell inserts an event at its tick (kdmGrid insertKdmEvent)
  organya: 'pass', // a note on an empty cell inserts an event into its track (organyaGrid insertOrganyaEvent)
  piyoPiyo: 'pass',
  maxTrax: 'n/a',
  mdl: 'pass',
  med: 'n/a',
  // .mmdc resolves to MMDC since d15a626ab1 (was 'med'): measured on captain planet - 1.mmdc, 2026-12-02
  mmdc: 'pass',
  easyTrax: 'pass',
  mod: 'pass',
  mtm: 'pass',
  musicAssembler: 'pass',
  okt: 'pass',
  plm: 'pass',
  psm: 'pass',
  ptm: 'pass',
  pumaTracker: 'pass',
  quadraComposer: 'pass',
  // quartet: the measured song is Quartet ST; a note on a blank row has no byte in its event stream and is refused with the reason.
  quartet: 'fail',
  robHubbard: 'pass',
  rtm: 'pass',
  s3m: 'pass',
  sidFactory2: 'n/a',
  sidmon1: 'pass',
  sidmon2: 'pass',
  soundControl: 'pass',
  soundMaster: 'pass',
  soundPlayer: 'pass',
  soundmon: 'pass',
  mugician: 'pass',
  ixalance: 'pass',
  cpsycle: 'pass',
  eupmini: 'pass',
  sonicArranger: 'pass',
  stm: 'pass',
  stp: 'pass',
  stx: 'pass',
  suntronic: 'pass',
  preTracker: 'pass',
  thePlayer40: 'pass',
  soundFactory: 'pass',
  // ronKlaren: a note on a row inside a wait splits it ([n][w] -> [n][a][note][w - a]); the grown track moves to the code hunk end and its track-list entries are repointed (RonKlarenParser.ts insertNote).
  ronKlaren: 'pass',
  // synthDream: a note on a row inside a held command cuts that command and inserts a note command; the grown stream moves to the file end and every track entry is repointed (synthDreamEdits.ts).
  synthDream: 'pass',
  // timFollin: a note on a row inside a held note splits it ([note][length] -> [note][d][new][length - d]), the stream addresses after the cut move by 2 (timFollinEdits.ts addNote).
  timFollin: 'pass',
  // tonyWilliams: a note on a row inside a held note or rest cuts it (duration, note, duration restored) and relocates the tail (tonyWilliamsEdits.ts).
  tonyWilliams: 'pass',
  // beathoven: a note on an empty row inside a held plain note splits it ([num][dur] -> [num][d][new][dur - d]); the grown stream moves to the code hunk end and its track-list entries are repointed (beathovenEdits.ts addNote).
  beathoven: 'pass',
  // soundProgrammingLanguage: a note on an empty row inside a held note splits it ([Cd][N][C(H-d)][new][CH], +4 bytes) using the 0xF4 padding behind it in the same run; call/jump relocations among the moved bytes are raised (soundProgrammingLanguageEdits.ts addNote).
  soundProgrammingLanguage: 'pass',
  // dynamicSynthesizer: patterns are fixed-size word arrays; a note on an empty step overwrites its zero word in place, nothing grows (dynamicSynthesizerEdits.ts).
  dynamicSynthesizer: 'pass',
  // riffRaff: a note on a held row splits the covering note or rest at rates the module already uses (a half no one rate makes is held on with Rest commands); the grown pattern moves to the end of the code hunk (riffRaffEdits.ts).
  riffRaff: 'pass',
  mcmd: 'pass',
  // wallyBeben: a note on a row past its phrase's end copies the phrase to the file end with rests and the note, repointing its table entry (wallyBebenEdits.ts).
  wallyBeben: 'pass',
  // richardJoseph: a note inside a held row splits the hold, a note after a stopped voice goes before the end-of-pattern byte; the pattern chunk and later pattern pointers grow by one (richardJosephEdits.ts).
  richardJoseph: 'pass',
  fashionTracker: 'pass',
  davidHanney: 'pass',
  ems: 'pass',
  // howieDavies: a note on a held row cuts the covering note's rest in two; the grown pattern moves to the end of the code hunk (howieDaviesEdits.ts).
  howieDavies: 'pass',
  synthesis: 'pass',
  tcbTracker: 'pass',
  tfmMusicMaker: 'pass',
  tfmx: 'pass',
  ult: 'pass',
  unic: 'pass',
  xm: 'pass',
  // fmTracker, cdfm67: libopenmpt plays them, measured 2026-12-13.
  fmTracker: 'pass',
  cdfm67: 'pass',
  // anders0land: a note on a row an event holds splits the event; the grown pattern moves to the end of the mdt chunk (insertAnders0landNote, nuadeAnders0landAddedNote.test.ts).
  anders0land: 'pass',
  amComposer: 'pass',
  // dirkBialluch: a note on a held row splits its event; on a row where the voice idles, waits and the note go in front of the idle event (DirkBialluchExporter.ts).
  dirkBialluch: 'pass',
  // fcBsi: the insert splits the held note's duration (0x80|k, held, 0x80|(D-k), new, 0x80|D) inside its 256-byte
  // pattern; no room for 4 more bytes is refused with the export warning (fcBsiEditable.test.ts).
  fcBsi: 'pass',
  // dtl: played from the grid; DtlExporter writes the whole grid.
  dtl: 'n/a',
  // Measured 2026-12-21 (liveEditHeard.test.ts): 'fail' = none of the first 26 blank cells tried came back with the note.
  lme: 'fail',
  fredGray: 'some',
  aProSys: 'pass',
  maximumEffect: 'fail',
  steveBarrett: 'fail',
  specialFX: 'fail',
  jasonBrooke: 'fail',
  earAche: 'pass',
  paulShields: 'fail',
  infogrames: 'fail',
  coreDesign: 'fail',
  pierreAdane: 'fail',
  synthPack: 'fail',
  seanConran: 'fail',
  maniacsOfNoise: 'pass',
  medley: 'pass',
  desire: 'some', // a stored rest takes a note in place; the rows of a wait have no byte
  paulRobotham: 'some', // a stored tie takes a note in place; the rows of a wait have no byte
  paulSummers: 'fail',
  markCooksey: 'fail',
  // tme: every row of a track is a stored step; notes past the player's three octaves are refused.
  tme: 'pass',
  // psa: every row is a stored four-byte cell.
  psa: 'pass',
  // tomyTracker: every row is a stored four-byte cell.
  tomyTracker: 'pass',
  // gluemon: every row is a stored byte.
  gluemon: 'pass',
  // thomasHermann: every row is a stored three-byte cell.
  thomasHermann: 'pass',
  // musicMaker: the event that covers the row is split; rows of a pause or a glide are refused (exportedEditRefusal.ts).
  musicMaker: 'pass',
  musicMaker4V: 'pass',
  musicMaker8V: 'pass',
  // jasonPage: only a stored rest takes a note, and the songs hold 4 such rows (emptyRowRefusal lets those through); every other empty row is a wait.
  jasonPage: 'fail',
  // scumm: a new event in the voice's list; the list moves to the file end.
  scumm: 'pass',
  // seanConnolly: a rest takes the note in place; inside a sounding note the event is cut in two and the pattern moves to the file end.
  seanConnolly: 'pass',
  markII: 'pass',
  mikeDavies: 'fail',
  ashleyHogg: 'fail',
  pmd: 'fail',
};

export const GRID_PLAN_FILE = 'thoughts/shared/plans/2026-10-07-grid-from-replayer-walk.md';

/** Grid is the replayer's own walk; each entry names its oracle test. */
export const WALK_GRIDS: Record<string, string> = {
  // C++ walk of the EUP event stream (eup_grid.cpp); the test plays EUPPlayer and compares every note.
  eupmini: 'src/lib/import/__tests__/eupminiWasmGridMatchesPlayer.test.ts',
  speedySystem: 'src/lib/import/formats/__tests__/speedyTickExactNuade.test.ts',
  sonicArrangerSas: 'src/lib/import/formats/__tests__/speedyTickExactNuade.test.ts',
  protrekkr: 'src/lib/import/__tests__/protrekkrWasmGridMatchesPlayer.test.ts',
  sidmon1: 'src/engine/__tests__/sidmon1GridMatchesUade.test.ts',
  ronKlaren: 'src/lib/import/formats/__tests__/ronKlarenTickExactNuade.test.ts',
  soundFactory: 'src/lib/import/formats/__tests__/soundFactoryTickExactNuade.test.ts',
  // All three Quartet forms: this test is Quartet ST; PCM is quartetTickExactNuade, PSG quartetPsgTickExactUade.
  quartet: 'src/lib/import/formats/__tests__/quartetStTickExactUade.test.ts',
  fred: 'src/lib/import/__tests__/fredEditorGridMatchesPlayer.test.ts',
  robHubbard: 'src/engine/__tests__/robHubbardGridIsPlayersWalk.test.ts',
  davidWhittaker: 'src/engine/__tests__/davidWhittakerGridVoices.test.ts',
  actionamics: 'src/engine/__tests__/actionamicsGridMatchesPlayer.test.ts',
  activisionPro: 'src/engine/__tests__/activisionProGridMatchesUade.test.ts',
  benDaglish: 'src/engine/__tests__/benDaglishGridMatchesPlayer.test.ts',
  soundMaster: 'src/engine/__tests__/soundMasterGridMatchesPlayer.test.ts',
  jochenHippelST: 'src/engine/__tests__/jochenHippelSTGridMatchesPlayer.test.ts',
  digitalSonixChrome: 'src/lib/import/__tests__/digitalSonixChromeGridMatchesPlayer.test.ts',
  jochenHippel7V: 'src/engine/__tests__/hippelTfmxGridMatchesPlayer.test.ts',
  suntronic: 'src/engine/__tests__/sunTronicGridMatchesPlayer.test.ts',
  futurePlayer: 'src/engine/__tests__/futurePlayerWalkMatchesPlayer.test.ts',
  musicAssembler: 'src/engine/__tests__/musicAssemblerWalkMatchesPlayer.test.ts',
  // C++ unroll (piece-wasm/src/piece_grid.h); the test runs piece_grid_test.cpp against the driver's tick().
  piece: 'src/lib/import/__tests__/pieceGridMatchesPlayer.test.ts',
  // C++ cell decode (t0ast_wasm.cpp grid exports); the test plays the engine and checks each row's pattern and cells.
  t0ast: 'src/lib/import/__tests__/t0astGridMatchesPlayer.test.ts',
  // C++ cell decode (berotracker_wasm.cpp grid exports); the test checks every pattern against the engine cells and each played row's pattern.
  beRoTracker: 'src/lib/import/__tests__/beRoTrackerGridMatchesPlayer.test.ts',
  // C cell decode (digmug.c dm_grid_* walk of the replayer); the test plays the engine and checks each row's notes and instruments.
  mugician: 'src/lib/import/__tests__/digitalMugicianWasmGridMatchesPlayer.test.ts',
  // C++ cell decode (ixs_grid.cpp, the replayer's own IT unpacker); the test plays the engine and checks each row's notes and instruments.
  ixalance: 'src/lib/import/__tests__/ixalanceWasmGridMatchesPlayer.test.ts',
  cpsycle: 'src/lib/import/__tests__/cpsycleWasmGridMatchesPlayer.test.ts',
  // The parser walks the song as the named nuade player does; an unreadable module opens with an empty grid.
  lme: 'src/engine/__tests__/lmeGridMatchesUade.test.ts',
  fredGray: 'src/lib/import/__tests__/fredGrayGridMatchesPlayer.test.ts',
  aProSys: 'src/engine/nuade/__tests__/aProSysGridFollowsPlayer.test.ts',
  maximumEffect: 'src/lib/import/formats/__tests__/maximumEffectTickExactNuade.test.ts',
  steveBarrett: 'src/engine/__tests__/steveBarrettGridMatchesUade.test.ts',
  specialFX: 'src/engine/__tests__/specialFXGridMatchesUade.test.ts',
  jasonBrooke: 'src/engine/nuade/__tests__/jasonBrookeGridMatchesPlayer.test.ts',
  earAche: 'src/lib/import/formats/__tests__/earAcheTickExactNuade.test.ts',
  jankoMrsicFlogel: 'src/lib/import/formats/__tests__/jankoMrsicFlogelTickExactNuade.test.ts',
  paulShields: 'src/lib/import/formats/__tests__/paulShieldsTickExactNuade.test.ts',
  infogrames: 'src/lib/import/formats/__tests__/infogramesTickExactNuade.test.ts',
  coreDesign: 'src/lib/import/formats/__tests__/coreDesignTickExactNuade.test.ts',
  pierreAdane: 'src/lib/import/formats/__tests__/pierreAdaneTickExactNuade.test.ts',
  synthPack: 'src/lib/import/formats/__tests__/synthPackTickExactNuade.test.ts',
  seanConran: 'src/lib/import/formats/__tests__/seanConranTickExactNuade.test.ts',
  maniacsOfNoise: 'src/lib/import/formats/__tests__/maniacsOfNoiseTickExactNuade.test.ts',
  medley: 'src/lib/import/formats/__tests__/medleyTickExactNuade.test.ts',
  markCooksey: 'src/lib/import/formats/__tests__/markCookseyTickExactNuade.test.ts',
  scumm: 'src/lib/import/formats/__tests__/scummTickExactNuade.test.ts',
  tme: 'src/lib/import/formats/__tests__/tmeTickExactNuade.test.ts',
  psa: 'src/lib/import/formats/__tests__/psaTickExactNuade.test.ts',
  tomyTracker: 'src/lib/import/formats/__tests__/tomyTrackerTickExactNuade.test.ts',
  gluemon: 'src/lib/import/formats/__tests__/glueMonTickExactNuade.test.ts',
  thomasHermann: 'src/lib/import/formats/__tests__/thomasHermannTickExactNuade.test.ts',
  musicMaker: 'src/lib/import/formats/__tests__/musicMakerTickExactNuade.test.ts',
  musicMaker4V: 'src/lib/import/formats/__tests__/musicMakerTickExactNuade.test.ts',
  musicMaker8V: 'src/lib/import/formats/__tests__/musicMakerTickExactNuade.test.ts',
  jasonPage: 'src/lib/import/formats/__tests__/jasonPageTickExactNuade.test.ts',
  seanConnolly: 'src/lib/import/formats/__tests__/seanConnollyTickExactNuade.test.ts',
  desire: 'src/lib/import/formats/__tests__/desireTickExactNuade.test.ts',
  paulRobotham: 'src/lib/import/formats/__tests__/paulRobothamTickExactNuade.test.ts',
  paulSummers: 'src/lib/import/formats/__tests__/paulSummersTickExactNuade.test.ts',
  krisHatlelid: 'src/lib/import/formats/__tests__/krisHatlelidTickExactNuade.test.ts',
  markII: 'src/lib/import/formats/__tests__/markIITickExactNuade.test.ts',
  mikeDavies: 'src/lib/import/formats/__tests__/mikeDaviesTickExactNuade.test.ts',
  ashleyHogg: 'src/lib/import/formats/__tests__/ashleyHoggTickExactNuade.test.ts',
  pmd: 'src/lib/import/formats/__tests__/pmdTickExact.test.ts',
};

/** Scope view by design: no pattern grid exists or can exist. */
export const SCOPE_GRIDS: Record<string, string> = {
  c64sid: 'SIDParser runs 6502 and intercepts SID writes (player program, register log) [h: 39p/7488r/5796n]',
  uade_pn: 'Pokeynoise: the file is an Atari 6502 program that writes POKEY registers (nuade pn_cpu.c runs it), no score in it',
  vgm: 'VGMParser rebuilds notes from chip register writes (register log) [h: 1p/768r/298n]',
  ym: 'ZxtuneParser shell; engine plays [h: 17th.ym THROW fileName.replace]',
  nsf: 'GameMusicParser: header only, scope view (parser comment) [h: 1p/320r/0n]',
  sap: 'SAPParser 6502 emulation of POKEY writes; scope view (ledger: SAP/ASAP/AY/SNDH open in scope view) [h: 1p/900r',
  'asap-native': 'AsapParser: metadata only; ASAP engine plays',
  ay: 'AYParser: AY registers per frame from aylet = register view of the Z80 program [h: 1p/48r/0n]',
  snevenTracker: 'refused by name: no player here (songs open no grid)',
  gsf: 'GsfParser: ARM program; engine only',
  atariSequence: 'refused by name: no player here; sequencer unidentified',
  s98: 'S98Parser: header only; register log [h: 1p/64r/0n]',
  gbs: 'GameMusicParser header only [h: 1p/256r/0n]',
  hes: 'GameMusicParser header only [h: 1p/384r/0n]',
  kss: 'GameMusicParser header only [h: 1p/512r/0n]',
  spc: 'GameMusicParser header only [h: 1p/512r/0n]',
  gym: 'GameMusicParser header only [h: 1p/512r/0n]',
  sndh: 'SNDHParser reads tag header only; 68000 player program (psgplay), scope view [h: 1p/192r/0n]',
  qsf: 'QsfParser: Z80 program + ROM; engine only',
  fmp: 'FmplayerParser: raw binary to engine, empty grid',
  zxtune: 'ZxtuneParser: minimal shell for PT2/STC/VTX/SQT/ASC...; ZXTune engine plays (PT3 has its own key)',
  v2m: 'V2MParser decodes the events as the V2M player does (v2seq.cpp Tick); V2 synth engine plays',
  uax: 'UAXParser: Unreal sound ripper, samples + one empty pattern (no song)',
  uade_fw: 'Generated UADE-only alias for the fw. prefix (formatRegistryData.ts uade_ list); the forgottenWorlds entry claims the same fw. prefix and .fw extension with its own native parser (DIRECT), so this key has no grid of its own',
  uade_cus: 'UADE cannot run the player, no oracle can exist (plan D2)',
};

/** Reconstructed grids, each with the plan unit that replaces it with a walk or a decode. */
export const RECONSTRUCTED_GRIDS: Record<string, string> = {
  midi: 'G11-midi',
  imagesMusicSystem: 'U20',
  musicLine: 'U9',
  sawteeth: 'U13',
  magneticFieldsPacker: 'G11-magneticFieldsPacker',
  laxity: 'G11-laxity',
  timeTracker: 'G11-timeTracker',
  cinemaware: 'G11-cinemaware',
  novoTradePacker: 'G11-novoTradePacker',
  alcatrazPacker: 'G11-alcatrazPacker',
  bladePacker: 'G11-bladePacker',
  multiMediaSound: 'G11-multiMediaSound',
  titanicsPacker: 'G11-titanicsPacker',
  ntsp: 'G11-ntsp',
  moshPacker: 'G11-moshPacker',
  nickPellingPacker: 'G11-nickPellingPacker',
  martinWalker: 'G11-martinWalker',
  andrewParton: 'G11-andrewParton',
  jesperOlsen: 'U18',
  kimChristensen: 'G11-kimChristensen',
  adpcmMono: 'G11-adpcmMono',
  janneSalmijarvi: 'G11-janneSalmijarvi',
  midiLoriciel: 'G11-midiLoriciel',
  onEscapee: 'G11-onEscapee',
  paulTonge: 'G11-paulTonge',
  mdx: 'G11-mdx',
  adplug: 'G11-adplug',
  ufo: 'G11-ufo',
  amiga_formats_catchall: 'G11-amiga_formats_catchall',
  uade_abk: 'G11-uade-only',
  uade_agi: 'G11-uade-only',
  uade_bfc: 'G11-uade-only',
  uade_bsi: 'G11-uade-only',
  uade_fc_bsi: 'G11-uade-only',
  uade_cust: 'G11-uade-only',
  uade_custom: 'G11-uade-only',
  uade_mkiio: 'G11-uade-only',
  uade_mg: 'G11-uade-only',
  uade_hn: 'G11-uade-only',
  uade_thn: 'G11-uade-only',
  uade_mtp2: 'G11-uade-only',
  uade_arp: 'G11-uade-only',
  uade_hip: 'G11-uade-only',
  uade_sog: 'G11-uade-only',
  uade_mok: 'G11-uade-only',
  uade_mso: 'G11-uade-only',
  uade_sa_p: 'G11-uade-only',
  uade_lion: 'G11-uade-only',
  uade_sa_old: 'G11-uade-only',
  uade_tw: 'G11-uade-only',
  uade_sun: 'G11-uade-only',
  uade_synmod: 'G11-uade-only',
  uade_thx: 'G11-uade-only',
  uade_tfhd1_5: 'G11-uade-only',
  uade_tfhd7v: 'G11-uade-only',
  uade_tfhdpro: 'G11-uade-only',
  uade_tfmx1_5: 'G11-uade-only',
  uade_tfmx7v: 'G11-uade-only',
  uade_tfmxpro: 'G11-uade-only',
  uade_ah: 'G11-uade-only',
  uade_bvs: 'G11-uade-only',
  uade_cba: 'G11-uade-only',
  uade_chip: 'G11-uade-only',
  uade_cd: 'G11-uade-only',
  uade_dlw: 'G11-uade-only',
  uade_fp2: 'G11-uade-only',
  uade_fredmon: 'G11-uade-only',
  uade_mxt: 'G11-uade-only',
  uade_mxtx: 'G11-uade-only',
  uade_nt: 'G11-uade-only',
  uade_ntsp: 'G11-uade-only',
  uade_psum: 'G11-uade-only',
  uade_rhst: 'G11-uade-only',
  uade_rkl: 'G11-uade-only',
  uade_sc2: 'G11-uade-only',
  uade_sil: 'G11-uade-only',
  uade_tomy: 'G11-uade-only',
  uade_st: 'G11-uade-only',
  uade_ins: 'G11-uade-only',
};

/** Direct decodes of a stored pattern format (or libopenmpt). */
export const DIRECT_GRIDS: readonly string[] = [
  // pt3: pt3-wasm C++ decode, grid notes equal the Bulba player in aylet (pt3GridMatchesAylet.test.ts).
  'pt3',
  // ayStructured (ZXAY STRC): bbmp's replayer in the aylet wasm reads the same patterns (strcGridMatchesAylet.test.ts).
  'ayStructured',
  // MMDC: block bytes decoded by mmdcCodec.ts, grid + strans equals the MMDC player's notes in UADE (mmdcGridMatchesPlayer.test.ts).
  'fur', 'ned', 'dmf', 'hvl', 'okt', 'med', 'mmdc', 'digi', 'deltaMusic2', 'fc', 'soundmon', 'sidmon2', 'soundfx',
  'jamcracker', 'quadraComposer', 'amosMusicBank', 'sonicArranger', 'inStereo2', 'inStereo1',
  'inStereoAmbiguous', 'hippelCoso', 'tfmx', 'artOfNoise', 'digitalSymphony', 'graoumfTracker2',
  'symphoniePro', 'digiBoosterPro', 'pumaTracker', 'synthesis', 'digitalSoundStudio',
  'chuckBiscuits', 'iceTracker', 'gameMusicCreator', 'faceTheMusic', 'soundControl', 'kris',
  'deltaMusic1', 'ams', 'iffSmus', 'richardJoseph', 'daveLowe', 'pt36', 'preTracker', 'jeroenTel',
  'zoundMonitor', 'tcbTracker', 'steveTurner', 'maxTrax', 'fashionTracker',
  'soundPlayer', 'customMade', 'peterVerswyvelenPacker', 'tronic', 'anders0land', 'robHubbardST', 'artAndMagic', 'goatTracker',
  // SID-Wizard: sidwiz_bridge.cpp swm_decode reads the stored patterns and orderlists; edits go back through swm_set_cell/swm_encode and SID-Maker (sidWizardEditReachesPsid.test.ts).
  'sidWizard',
  'sidFactory2', 'cheesecutter', 'stoneTracker', 'amigaHybrid', 'tfmMusicMaker', 'composer667', 'fmTracker',
  'imagoOrpheus', 'cdfm67', 'easyTrax', 'karlMorton', 'xmf', 'madTracker2', 'psm', 'unic', 'mtm',
  '669', 'far', 'plm', 'ult', 'rtm', 'dsm', 'dtm', 'stm', 'stx', 'nru', 'ptm', 'gdm', 'stk', 'stp',
  'mdl', 'amf', 'j2b', 'mo3', 'itp', 'nst', 'wow', 'kt', 'xrns', 'mod', 'xm', 'it', 's3m',
  // MONOTONE stores 4-track patterns; ANSI music stores one PLAY string the parser lays on rows.
  'monotone', 'ansiMusic', 'kdm', 'organya', 'piyoPiyo', 'jxs', 'tonyWilliams',
  // Ben Daglish SID: nuade's tables (nw_bds_layout) walk to a tick grid (benDaglishSIDGrid.ts), no oracle yet.
  'benDaglishSID',
  // Darius Zendeh (registry key uade_dz): nuade's tables (nw_dz_layout) and the replayer's row grammar, no oracle yet.
  'uade_dz',
  // SynthDream: the command streams decode to a read-only tick grid (synthDreamGrid.ts), no oracle yet.
  'synthDream',
  // Tim Follin: the command streams decode to a read-only tick grid (timFollinGrid.ts), no oracle yet.
  'timFollin',
  // Voodoo Supreme Synthesizer: the four voice track streams decode to a read-only tick grid (voodooSupremeGrid.ts), measured against UADE's AUDxPER log (voodooGridMatchesPaula.test.ts).
  'uade_vss',
  // Beathoven Synthesizer: the command streams decode to a read-only tick grid (beathovenGrid.ts), no oracle yet.
  'beathoven',
  // Sound Programming Language: the command streams decode to a read-only tick grid (soundProgrammingLanguageGrid.ts), no oracle yet.
  'soundProgrammingLanguage',
  // Dynamic Synthesizer: the command streams decode to a read-only tick grid (dynamicSynthesizerGrid.ts), no oracle yet.
  'dynamicSynthesizer',
  // AXS: the C++ block parse (axs.cpp via axsEditWasm) is the grid, one pattern per block (AxsParser.ts header). Grid speed/BPM are the replayer's SHDR clock (axs_start_speed/bpm); live edits go grid-cell -> axs_set_grid_cell, decoded in C++ (axsLiveEdit.test.ts).
  'axs',
  // FamiTracker: the Furnace WASM loader decodes the stored patterns, same path as fur.
  'famitracker',
  // pxtone: the C++ grid over the replayer's own event list (pxtone_grid_*, pxtoneGrid.test.ts); edits swap into the engine (pxtoneLiveEdit.test.ts) and PxtoneExporter writes them. Velocity, volume and pan columns not shown.
  'pxtone',
  // Buzzic 1/2: one 16-row pattern per block, cells from the pattern/sequence tables (buzGrid.ts, buz.test.ts); edits reload BuzEngine (buzModuleEdits.ts).
  'buz',
  // Riff Raff: the pattern and track list streams decode to a read-only tick grid (riffRaffGrid.ts), no oracle yet.
  'riffRaff',
  // The Player 4.0A: the C++ codec (p40a_wasm.cpp) expands the track entries (back references, repeats) into the grid; edited tracks are appended to the file end (thePlayer40Editable.test.ts).
  'thePlayer40',
  // MCMD: the fixed 4-voice two-byte cell pool is the grid, read and written in place (MCMDParser.ts getCellFileOffset).
  'mcmd',
  // Wally Beben: the phrase note bytes are the grid, read and written in place (WallyBebenParser.ts getCellFileOffset).
  'wallyBeben',
  // EMS: the fixed 64-row 4-voice four-byte cell pool is the grid, read and written in place (EMSParser.ts getCellFileOffset).
  'ems',
  // EMS v6: the sub-song's track lists and pattern command streams read as a tick grid, each note cell tied to its note byte (EMSv6Parser.ts noteBytes), written in place by EmsV6Exporter.
  'emsv6',
  // David Hanney: the BLK chunk row pools are the grid, read and written in place (DavidHanneyParser.ts getCellFileOffset).
  'davidHanney',
  // Howie Davies: the position lists and patterns decode to a read-only tick grid (howieDaviesGrid.ts), no oracle yet.
  'howieDavies',
  // Silmarils, Forgotten Worlds, Major Tom: the native parser decodes the stream to an editable grid, exported byte-exact with note edits written in place.
  'silmarils', 'forgottenWorlds', 'majortom',
  // Cinter4: decodeCinter4Music inverts the compiled per-tick note words and folds them to an editable grid (Cinter4Parser.ts), byte-exact round trip (cinter4Music.roundtrip.test.ts); corpus public/test-automatic.cinter4, public/back_in_space.cinter4. Playback stays on the WASM replayer until edited.
  'cinter4',
  // SunVox: the SunVox library's own stored patterns (SunVoxEngine.getPatterns in songBranches.ts), song-mode SunVoxSynth plays.
  'sunvox',
  // AM-Composer: the stored per-voice note and effect streams, one row per step (AmComposerParser.ts), written back by its exporter; no oracle yet.
  'amComposer',
  // Dirk Bialluch: the MPTN event streams read by the player's own event rules to one row per sequencer turn (DirkBialluchParser.ts); no oracle yet.
  'dirkBialluch',
  // Future Composer BSI: nuade's replayer walk (nw_fcbsi_walk) laid on one 6-tick row speed (FCBSIParser.ts), note bytes written in place; no oracle yet.
  'fcBsi',
  // Drum Traker: dtl-wasm decodes the stored 16-row patterns (DtlParser.ts).
  'dtl',
  // 8 Voices: the C++ loader (voices8.cpp, transcribed from the editor's 68k code) reads the stored 64-row, 8-channel cells (voices8_grid_pattern); checked on the one known song, no oracle yet.
  'voices8',
  // Behringer TD-3: the stored 16-step record by published layout documents (TD3PatternLoader.ts header), not from firmware; one song checked against its published step sheet, no oracle yet.
  'td3',
];

export function gridProvenanceOf(key: string): GridProvenance | null {
  const base = ((): GridProvenance | null => {
    if (key in WALK_GRIDS) return { source: 'WALK', oracleTest: WALK_GRIDS[key] };
    if (key in RECONSTRUCTED_GRIDS) return { source: 'RECONSTRUCTED', planUnit: RECONSTRUCTED_GRIDS[key] };
    if (key in SCOPE_GRIDS) return { source: 'SCOPE', reason: SCOPE_GRIDS[key] };
    if (DIRECT_GRIDS.includes(key)) return { source: 'DIRECT' };
    return null;
  })();
  if (!base) return base;
  return {
    ...base,
    ...(key in EXPORT_ROUND_TRIP ? { exportRoundTrip: EXPORT_ROUND_TRIP[key] } : {}),
    ...(key in LIVE_EDIT ? { liveEdit: LIVE_EDIT[key] } : {}),
    ...(key in LIVE_WHILE_PLAYING ? { liveWhilePlaying: LIVE_WHILE_PLAYING[key] } : {}),
  };
}
