/**
 * exporterFixtures.map.ts — REAL committed song fixtures for the EXPORTER round-trip
 * harness (Phase 1, Task 1.2). Sibling of the encoder harness's fixtures.map.ts, but
 * scoped to the dedicated exporters in src/lib/export/*Exporter.ts that the native
 * export router (src/lib/export/nativeExportRouter.ts) dispatches to.
 *
 * The exporter list itself is SOURCED from the router at test time:
 *   - LAYOUT_EXPORTERS  (keyed on song.uadePatternLayout.formatId) — enumerated live by
 *                        the harness importing that map; here we only supply a fixture per
 *                        layout formatId in LAYOUT_FIXTURES.
 *   - the named-format branches (keyed on song.format, e.g. JamCracker, SMON, MOD, FC,
 *                        HVL/AHX, KT, …) — hand-listed in NAMED_EXPORTERS because they are
 *                        not keyed on a layout formatId.
 *
 * House rule: real songs only, and only files tracked by git (untracked local songs fail
 * in CI). Where a router branch has no committed fixture, it is recorded 'missing-fixture'
 * by the harness (explicit, never silently skipped) so Task 1.3 can fill the gap.
 *
 * Task-1.3 ownership: this file is EXPORTER-only and lives under src/lib/export/__tests__.
 * It does NOT touch the shared encoder fixtures.map.ts (that map is owned elsewhere). Some
 * paths here are shared with the encoder map by coincidence of format — that is fine, they
 * are independent read-only lookups.
 */

/**
 * layoutFormatId → committed fixture whose native parser attaches that layout. Only ids
 * with a real committed fixture appear; the rest are reported 'missing-fixture' by the
 * harness (it diffs these keys against LAYOUT_EXPORTERS from the router).
 */
export const LAYOUT_FIXTURES: Record<string, string> = {
  musicLine: 'public/data/songs/musicline-editor/harmonic disorder.ml',
  musicAssembler: 'public/data/songs/music-assembler/thanatos.ma',
  futurePlayer: 'public/data/songs/future-player/hybris.fp',
  // binary reality.dss is Digital Sound Studio, not Digital Symphony; drwho_final4.dsym
  // carries the real BASSTRAK magic.
  digitalSymphony: 'public/data/songs/digital-symphony/drwho_final4.dsym',
  // A ChipTracker song saved with a .mod name: the KRIS magic sits at offset 952.
  kris: 'public/data/songs/chiptracker/chuck rock - chuckrock.mod',
  hippelCoSo: 'public/data/songs/hippel-coso/prehistoric_tale.hipc',
  inStereo2: 'public/data/songs/instereo!-2.0/spaceflight.is20',
  tomyTracker: 'public/data/songs/tomy-tracker/irrepressible intro.sg',
  glueMon: 'public/data/songs/gluemon/memphis.glue',
  multiMediaSound: 'public/data/songs/multimedia-sound/bottle popper.mms',
  tme: 'public/data/songs/the-musical-enlightenment/64 conversion.tme',
  majortom: 'public/data/songs/major-tom/pseudofever.arp',
  customMade: 'public/data/songs/custommade/cm.viking_child',
  infogrames: 'public/data/songs/infogrames/bob4e.dum',
  forgottenWorlds: 'public/data/songs/forgotten-worlds/forgotten worlds intro.fw',
  lme: 'public/data/songs/leggless-music-editor/the punisher gameover.lme',
  peterVerswyvelenPacker: 'public/data/songs/peter-verswyvelen/zarathrusta title.pvp',
  tronic: 'public/data/songs/tronic/crystal.dp',
  dariusZendeh: 'public/data/songs/darius-zendeh/crash and burn.dz',
  silmarils: 'public/data/songs/silmarils/silmarils_smallest.mok',
  pierreAdane: 'public/data/songs/pierre-adane-packer/Ivanhoe_ivanhoe - bonus.pap',
  synthPack: 'public/data/songs/synth-pack/centerbase soft.osp',
  maximumEffect: 'public/data/songs/maximum-effect/MAX.DinosaurDetective music1',
  desire: 'public/data/songs/desire/batmanreturns.dsr',
  coreDesign: 'public/data/songs/core-design/dynamite dux.core',
  anders0land: 'public/data/songs/anders-oland/primemover 07.hot',
  format669: 'public/data/songs/composer-669/speed fighter.669',
  mtm: 'public/data/songs/multi-tracker/anonymous in 4ce.mtm',
  far: 'public/data/songs/farandole-composer/m31.far',
  ptm: 'public/data/songs/protracker-iff/rew_vibr.ptm',
  plm: 'public/data/songs/disorder-tracker-2/hyper geckoo.plm',
  stm: 'public/data/songs/scream-tracker-2/slideshow i.stm',
  stx: 'public/data/songs/screamtracker-stmik/futurebrain.stx',
  ams: 'public/data/songs/velvet-studio/kernel.ams',
  graoumfTracker2_gt2: 'public/data/songs/graoumf-tracker-2/gimmekuh.gt2',
  mdl: 'public/data/songs/digi-trakker/rohadtjo.mdl',
  ult: 'public/data/songs/ultra-tracker/seasons.ult',
  stoneTracker: 'public/data/songs/stonetracker/hypnosphere.spm',
  amigaHybrid: 'public/data/songs/amiga-hybrid/test-song.hyb',
  daveLowe: 'public/data/songs/dave-lowe/incredibleshrinkingsphere.dl',
  jeroenTel: 'public/data/songs/jeroen-tel/stormlord title.jt',
  paulRobotham: 'public/data/songs/paul-robotham/dawnpatrol-sad.dat',
  paulShields: 'public/data/songs/paul-shields/jug-hiscore.ps',
  maniacsOfNoise: 'public/data/songs/maniacs-of-noise/gyroscope.mon',
  paulSummers: 'public/data/songs/paul-summers/everton_fc_-_jingles.snk',
  ronKlaren: 'public/data/songs/ron-klaren/astra 2.rk',
  uade_vss: 'public/data/songs/voodoo/voo8.vss',
  deltaMusic1: 'public/data/songs/delta-music/triplex1.dm',
  deltaMusic2: 'public/data/songs/delta-music-2/asperity megademo 3.dm2',
  digitalMugician: 'public/data/songs/digital-mugician/believe.dmu',
  sidmon1: 'public/data/songs/sidmon-1/anarchy.sid1',
  sonicArranger: 'public/data/songs/sonic-arranger/almighty.sa',
  tfmx: 'public/data/songs/tfmx/mdat.rocknroll',
  fredEditor: 'public/data/songs/fredmon/bomb jack.fred',
  soundfx: 'public/data/songs/soundfx/operation_stealth.sfx',
  tcbTracker: 'public/data/songs/tcb-tracker/cannonfodder.tcb',
  digitalSonixChrome: "public/data/songs/digital-sonix-and-chrome/dragon'sbreath ingame 1.dsc",
  jochenHippelST: 'public/data/songs/hippel-st/crown arabia.hst',
  soundMaster: 'public/data/songs/sound-master-ii-v3/doofus 3.sm3',
  gameMusicCreator: 'public/data/songs/game-music-creator/knights_of_sky.gmc',
  quadraComposer: 'public/data/songs/quadra-composer/synth_corn.emod',
  markCooksey: 'public/data/songs/mark-cooksey/mighty bombjack.mc',
  activisionPro: 'public/data/songs/activision-pro/gettysburg.avp',
  digiBoosterPro: 'public/data/songs/digibooster-pro/invisibility.dbm',
  faceTheMusic: 'public/data/songs/face-the-music/rock.ftm',
  sawteeth: 'public/data/songs/sawteeth/okolaNUKE.st',
  earAche: 'public/data/songs/earache/bladerunner.ea',
  pt41: 'public/data/songs/mod/libpt4-pt4x_40.mod',
  speedySystem: 'public/data/songs/speedy-system/pauker rap 2.ss',
  iffSmus: 'public/data/songs/iff-smus/radiokomppi.smus',
  actionamics: 'public/data/songs/actionamics/dynablaster.ast',
  monotone: 'src/lib/import/__tests__/fixtures/monotone/PRELUDE.MON',
  soundFactory: 'public/data/songs/soundfactory/im maien.psf',
  soundControl: 'public/data/songs/soundcontrol/north sea inferno ongame1.sc',
  c67: 'public/data/songs/composer-670-cdfm/amnesia_credits.c67',
  zoundMonitor: 'public/data/songs/zoundmonitor/sonjavanveen.sng',
  composer667: 'public/data/songs/composer-667/speed fighter.667',
  nru: 'public/data/songs/noiserunner/howiedavies.nru',
  ims: 'public/data/songs/images-music-system/chip5.ims',
  stp: 'public/data/songs/soundtracker-pro-ii/noname.stp',
  unic: 'public/data/songs/unic-tracker/african dreams.unic',
  ashleyHogg: 'public/data/songs/ashley-hogg/ash.nobby the aardvark',
  krisHatlelid: 'public/data/songs/kris-hatlelid/fiendish freddys - songs.kh',
  seanConnolly: 'public/data/songs/sean-connolly/surf ninjas.scn',
  seanConran: 'public/data/songs/sean-conran/count_duckula.scr',
  benDaglishSID: 'public/data/songs/ben-daglish-sid/terramex.bds',
  jasonBrooke: 'public/data/songs/jason-brooke/ikari warriors.jb',
  mikeDavies: 'public/data/songs/mike-davies/strider.md',
  scumm: 'public/data/songs/scumm/zaktitle.scumm',
  // mule.src has the notice and no layout (its grid cannot name every fired note), so the exporter would wrap its own mule.src template: nothing measured
  sunTronic: 'public/data/songs/suntronic/gliders.src',
  tonyWilliams: 'public/data/songs/sound-images/future basketball main.tw',
  jxs: 'public/data/songs/jaytrax/popcorn.jxs',
  kdm: 'public/data/songs/ken-silverman-kdm/flysong.kdm',
  davidHanney: 'public/data/songs/david-hanney/tearaway_thomas.dh',
  psa: 'public/data/songs/professional-sound-artists/the punisher - title.psa',
  thomasHermann: 'public/data/songs/thomas-hermann/thm.blueangel69',
  ems: 'public/data/songs/ems/je taime.ems',
  emsv6: 'public/data/songs/ems/perception.ems',
  mcmd: 'public/data/songs/mcmd/ep-trmonsterbusiness.mcmd',
  wallyBeben: 'public/data/songs/wally-beben/wicked.wb',
  richardJoseph: 'public/data/songs/richard-joseph/cannon fodder (intro).sng',
  tfmx7v: 'public/data/songs/hippel-7v/ghostbattle_gameover.hip7',
  jesperOlsen: 'public/data/songs/jesper-olsen/lollypop-subgame 01.jo',
  soundPlayer:'public/data/songs/scott-johnston/sjs.awesome',
  medley: 'public/data/songs/medley/combat.mso',
  quartetPcm: 'public/data/songs/quartet/qpa.DemoMusic',
  quartetSt: 'public/data/songs/quartet-st/demo5.4v',
  creativeMusicFile: 'public/data/songs/ad-lib/Creative Music File/Dan Froelich/donka.cmf',
  lucasArtsAdLib: "public/data/songs/ad-lib/LucasArts/Michael Land/dott - dwayne's room.laa",
  sierraAdLib: 'public/data/songs/ad-lib/Sierra/Ken Allen/Kings Quest 1/kq1 dance.sci',
  kenSilverman: "public/data/songs/ad-lib/Ken's AdLib Music/Ken Silverman/ken's labyrinth - wingame1.ksm",
  bobsAdLib: "public/data/songs/ad-lib/Bob's AdLib Music/_unknown/castle.bam",
  hscTracker: 'public/data/songs/ad-lib/HSC AdLib Composer/_unknown/rainyday.hsc',
  visualComposer: 'public/data/songs/ad-lib/Visual Composer/_unknown/romanza.rol',
  amusic: 'public/data/songs/ad-lib/AMusic/S.P.Y/wotrock.amd',
  surpriseAdlib: 'public/data/songs/ad-lib/Surprise! AdLib Tracker 2.0/Mildewy/polly.sa2',
  masterTracker: 'public/data/songs/ad-lib/Master Tracker/_unknown/title.mtr',
  mlatAdlib: 'public/data/songs/ad-lib/Mlat Adlib Tracker/Mem/firework.mad',
  digitalFm: 'public/data/songs/ad-lib/Digital FM/Silent Mode/smkerem.dfm',
  loudness: 'public/data/songs/ad-lib/Loudness Sound System/Matthias Steinwachs/hattrick - hat12.lds',
  beniTracker: 'public/data/songs/ad-lib/Beni Tracker/The Hardliner/action.pis',
  edlib: 'public/data/songs/ad-lib/EdLib D00/Drax/beyond minds.d00',
  quartet: 'public/data/songs/quartet-psg/horror zombies from crypt.sqt',
  mmdc: 'public/data/songs/octamed-mmdc/knightmare - ingame 3.mmdc',
  fashionTracker: 'public/data/songs/fashion-tracker/ivory tover ii.ex',
  organya: 'public/data/songs/organya/obj0640-1.org',
  artOfNoise: 'public/data/songs/art-of-noise/inside.blipp.aon',
  piyoPiyo: 'public/data/songs/studio-pixel---piyopiyo/obj0176-1.pmd',
  pmd: 'public/data/songs/pmd/ah01.m',
  davidWhittaker: 'public/data/songs/david-whittaker/apb.dw',
  robHubbard: 'public/data/songs/rob-hubbard/skateordie.rh',
  jankoMrsicFlogel: 'public/data/songs/janko-mrsic-flogel/spacestation.jmf',
  specialFX: 'public/data/songs/special-fx-st/wildwheels_ingame.jd',
  steveBarrett: 'public/data/songs/steve-barrett/street_fighter.sb',
  steveTurner: 'public/data/songs/steve-turner/offroad.jpo',
  thePlayer40: 'public/data/songs/packed-etc/gift of gods.p40a',
  markII: 'public/data/songs/mark-ii/astarrsonix.mk2',
  sonicArrangerSas: 'public/data/songs/speedy-a1-system/digital voyage.sas',
  robHubbardST: 'public/data/songs/rob-hubbard-st/battleships.rho',
  artAndMagic: 'public/data/songs/art-and-magic/agony-level1.aam',
  amComposer: 'public/data/songs/amc/krymini jingle 1.amc',
  dirkBialluch: 'public/data/songs/dirk-bialluch/tpu.timelock loader',
  aProSys: 'public/data/songs/aprosys/action.aps',
  benDaglish: 'public/data/songs/ben-daglish/motorhead-titleandingame.bd',
  synthDream: 'public/data/songs/synth-dream/sdr.monsterbusiness_5',
  dynamicSynthesizer: 'public/data/songs/dynamic-synthesizer/dns.ptc',
  soundProgrammingLanguage: 'public/data/songs/sound-programming-language/boulderdash.spl',
  riffRaff: 'public/data/songs/riff-raff/riffraff_smallest.riff',
  timFollin: 'public/data/songs/follin-player-ii/follin_smallest.tf',
  beathoven: 'public/data/songs/beathoven-synthesizer/beathoven_smallest.bss',
  howieDavies: 'public/data/songs/howie-davies/blazing_thunder.hd',
  chuckBiscuits: 'public/templates/chuckBiscuits.cba',
  jasonPage: 'public/data/songs/jason-page/jpn.fire and ice-1',
  synthesis: 'public/data/songs/synthesis/space sound.syn',
  dsm_dyn: 'public/templates/dsm_dyn.dsm',
  xmf: 'public/templates/xmf.xmf',
  amosMusicBank: 'public/templates/amosMusicBank.abk',
  fredGray: 'public/data/songs/fred-gray/eco.gray',
  fcBsi: 'public/data/songs/future-composer-bsi/newtek.bsi',
  // No committed fixture found (reported missing-fixture by the harness — Task 1.3):
  //   amosMusicBank, synthesis, dsm_dyn, xmf
};

export interface NamedExporterTarget {
  /** Stable ratchet key. */
  id: string;
  /** Human label / which router branch fires. */
  label: string;
  /** Committed fixture, or undefined => missing-fixture. */
  fixture?: string;
  /** True when the exporter reads live zustand stores rather than the passed song. */
  storeDependent?: boolean;
}

/**
 * Named-format router branches (dispatchNativeExport in nativeExportRouter.ts). These are
 * keyed on song.format (or an explicit layoutFormatId check), not on LAYOUT_EXPORTERS.
 */
export const NAMED_EXPORTERS: NamedExporterTarget[] = [
  { id: 'jamCracker', label: 'JamCracker (JamCrackerExporter)', fixture: 'public/data/songs/jamcracker/analogue_vibes.jam' },
  { id: 'soundMon', label: 'SMON (SoundMonExporter)', fixture: 'public/data/songs/bp-soundmon-2/nicktune1.bp' },
  { id: 'synTracker', label: 'SynTracker (SynTrackerExporter)', fixture: 'public/data/songs/syntracker/autumn melodies.synmod' },
  { id: 'mod', label: 'MOD bake (modExport)', fixture: 'public/data/songs/audio-sculpture/Forni/m.mod' },
  { id: 'fc', label: 'FC (FCExporter)', fixture: 'public/data/songs/future-composer-1.4/anthrox.fc' },
  { id: 'sidMon2', label: 'SidMon2 (SidMon2Exporter)', fixture: 'public/data/songs/sidmon-2/bruno_time.sid2' },
  { id: 'pumaTracker', label: 'PumaTracker (PumaTrackerExporter)', fixture: 'public/data/songs/pumatracker/liquid kids - lv1a.puma' },
  { id: 'octaMED', label: 'OctaMED (MEDExporter)', fixture: 'public/data/songs/octamed-mmd0/universal monsters - title.mmd0' },
  { id: 'hivelyHVL', label: 'HVL (HivelyExporter)', fixture: 'public/data/songs/hivelytracker/hexplosion.hvl' },
  { id: 'hivelyAHX', label: 'AHX (HivelyExporter)', fixture: 'public/data/songs/ahx/amanda.ahx' },
  { id: 'digiBooster', label: 'DIGI (DigiBoosterExporter)', fixture: 'public/data/songs/digibooster/the day after.digi' },
  { id: 'oktalyzer', label: 'OKT (OktalyzerExporter)', fixture: 'public/data/songs/oktalyzer/les granges brulees.okta' },
  { id: 'klystrack', label: 'KT (KlysExporter)', fixture: 'public/data/songs/klystrack/Ocean Loader III.kt' },
  { id: 'inStereo1', label: 'IS10 (InStereo1Exporter)', fixture: 'public/data/songs/instereo!/fantasi8.is' },
  { id: 'dtl', label: 'Drum Traker (DtlExporter)', fixture: 'public/data/songs/ad-lib/Drum Traker/Larry Tipton/bass beat.dtl' },
  { id: 'symphoniePro', label: 'Symphonie (SymphonieProExporter)', fixture: 'public/data/songs/symphonie/pas 2 jade.symmod' },
  // Store-dependent: reads useTrackerStore/useInstrumentStore, not the passed song. Headless
  // it exports from empty stores; kept for completeness, measured honestly.
  // Needs the Pxtone wasm (browser bundle); round trip and edit are measured in src/engine/__tests__/pxtoneExport.test.ts.
  { id: 'pxtone', label: 'PxTone (PxtoneExporter, wasm-dependent)', fixture: 'public/data/songs/piston-collage/obj1263-1.ptcop', storeDependent: true },
  { id: 'preTracker', label: 'PreTracker (PreTrackerExporter)', fixture: 'public/data/songs/pretracker/the little things.prt' },
  // No committed fixture found (reported missing-fixture — Task 1.3):
  { id: 'adPlug', label: 'AdPlug (AdPlugExporter)', fixture: 'public/templates/adplug.rad' },
];
