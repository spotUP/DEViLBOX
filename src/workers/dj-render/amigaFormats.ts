/**
 * Which files the DJ render worker plays with UADE. Every name of UADE's eagleplayer.conf is known here except
 * mmd0 to mmd3, which libopenmpt plays (amigaFormatsCoverUade.test.ts), so no song needs a server render.
 */

// ── UADE extensions for format routing ───────────────────────────────────────
// Synced with UADE_EXTENSIONS in UADEParser.ts — the authoritative source.
// AHX is also here (UADE handles it); isHivelyFormat() takes priority for AHX/HVL.
const AMIGA_EXTENSIONS = new Set([
  // ProTracker MOD + variants handled better by UADE than libopenmpt
  'mod',
  // AProSys, ActionAmics, ADPCM, AM-Composer, AMOS, Anders Öland, ArtAndMagic
  'aam', 'abk', 'act', 'adpcm', 'adsc', 'agi', 'ahx', 'alp', 'amc',
  'ams', 'aon', 'aon4', 'aon8', 'aps', 'arp', 'ash', 'ast',
  // BenDaglish, BladePacker, Beathoven, Andrew Parton
  'bd', 'bds', 'bfc', 'bp', 'bp3', 'bsi', 'bss', 'bye',
  // Cinemaware, ChipTracker, CoreDesign, custom/CustomMade, Chuck Biscuits, CDFM
  'c67', 'cba', 'cin', 'cm', 'core', 'cus', 'cust', 'custom',
  // DariusZendeh, DaveLowe, DavidHanney, DavidWhittaker, DeltaMusic, Desire
  'dat', 'dh', 'digi', 'dl', 'dl_deli', 'dln', 'dlm1', 'dlm2',
  'dm', 'dm1', 'dm2', 'dmu', 'dmu2', 'dns', 'doda', 'dp',
  'dsc', 'dsr', 'dss', 'dsym', 'dum', 'dw', 'dwold', 'dz',
  // EarAche, EMS, FashionTracker, FutureComposer variants
  'ea', 'emod', 'ems', 'emsv6', 'ex',
  'fc', 'fc-bsi', 'fc13', 'fc14', 'fc2', 'fc3', 'fc4',
  // FMTracker, Fred, FredGray, FuturePlayer, ForgottenWorlds, FaceTheMusic
  'fmt', 'fp', 'fred', 'ftm', 'fw',
  // GlueMon, GMC, GraoumfTracker, EarAche
  'glue', 'gm', 'gmc', 'gt2', 'gtk', 'gv',
  // HowieDavies, JochenHippel (hip/hip7/hipc/hst/mcmd/sog/s7g)
  'hd', 'hip', 'hip7', 'hipc', 'hmc', 'hn', 'hot', 'hrt', 'hst',
  // ImagesMusicSystem, Infogrames, InStereo
  'iff', 'ims', 'in', 'is', 'is20',
  // JamCracker, JankoMrsicFlogel, JasonBrooke, JasonPage, JeroenTel, JesperOlsen
  'jam', 'jb', 'jc', 'jcb', 'jcbo', 'jd', 'jmf', 'jo', 'jp', 'jpn', 'jpnd',
  'jpo', 'jpold', 'js', 'jt',
  // Kim, KrisHatlelid, Laxity, LegglessMusicEditor
  'kh', 'kim', 'kris', 'lme',
  // ManiacsOfNoise (mon), Mark Cooksey, MarkII, MajorTom, MaxTrax, Maximum Effect
  'ma', 'max', 'mc', 'mcmd', 'mcmd_org', 'mco', 'mcr', 'md', 'mdat',
  'med', 'mfp', 'mg', 'mii', 'mk2', 'mkii', 'mkiio', 'ml',
  'mm4', 'mm8', 'mmdc', 'mms', 'mok', 'mon', 'mon_old', 'mosh',
  'mp', 'mp_id', 'mso', 'mtp2', 'mug', 'mug2', 'mus', 'mxtx',
  // Nick Pelling, NovoTrade, NTSP
  'npp', 'np', 'np1', 'np2', 'np3', 'ntp',
  // Octa-MED, OktaLyzer, onEscapee
  'octamed', 'okt', 'okta', 'one', 'osp',
  // PaulRobotham, PaulShields, PaulSummers, PaulTonge, PeterVerswyvelen
  'pap', 'pat', 'pha', 'pn', 'powt', 'prt', 'ps', 'psf', 'psa', 'pt', 'pt36',
  'ptm', 'puma', 'pvp',
  // QuadraComposer, Quartet
  'qc', 'qpa', 'qts',
  // RichardJoseph, RiffRaff, RobHubbard
  'rh', 'rho', 'riff', 'rj', 'rjp', 'rk', 'rkb',
  // SeanConnolly, SeanConran, SCUMM, SIDMon, Silmarils, SonicArranger
  's-c', 's7g', 'sa', 'sa-p', 'sa_old', 'sas', 'sb', 'sc', 'scn', 'scr',
  'sct', 'scumm', 'sdata', 'sdr', 'sfc',
  'sfx', 'sfx13', 'sfx20', 'sg', 'sid', 'sid1', 'sid2',
  'sjs', 'sm', 'sm1', 'sm2', 'sm3', 'smod', 'smp', 'smpro',
  'smus', 'smn', 'sndmon', 'sng', 'snk', 'snx', 'soc', 'sog', 'sonic',
  'spl', 'spm', 'sqt', 'ss', 'st', 'sun', 'sym', 'symmod', 'syn', 'synmod',
  // TCB, TFMX variants, ThomasHermann, TimFollin, TimeTracker, Titanics, etc.
  'tcb', 'tf', 'tfhd1.5', 'tfhd7v', 'tfhdpro', 'tfmx', 'tfmx1.5', 'tfmx7v',
  'tfmxpro', 'tfx', 'thm', 'thn', 'tiny', 'tits', 'tme', 'tmk',
  'tpu', 'trc', 'tro', 'tronic', 'tsm', 'tw', 'two',
  // UFO, BladePacker, VoodooSupreme, WallyBeben, YM, ZoundMonitor
  'uds', 'ufo', 'vss', 'wb', 'ym', 'ymst', 'zen',
  // DigiBooster Pro, Protracker4
  'dbm', 'mod3',
  // PTK-Prowiz packed formats
  'mod_doc', 'mod15', 'mod15_mst', 'mod15_st-iv', 'mod15_ust',
  'mod_ntk', 'mod_ntk1', 'mod_ntk2', 'mod_ntkamp', 'mod_flt4', 'mod_comp',
  'mod_adsc4',
  // Prowiz packed module variants
  '4v', 'ac1', 'ac1d', 'aval', 'chan', 'cp', 'cplx', 'crb', 'di', 'eu',
  'fc-m', 'fcm', 'ft', 'fuz', 'fuzz',
  'ice', 'it1', 'kef', 'kef7', 'krs', 'ksm', 'lax',
  'mexxmp', 'mpro', 'nr', 'nru', 'ntpk',
  'p10', 'p21', 'p30', 'p40a', 'p40b', 'p41a', 'p4x', 'p50a', 'p5a', 'p5x',
  'p60', 'p60a', 'p61', 'p61a', 'p6x', 'pin',
  'pm', 'pm0', 'pm01', 'pm1', 'pm10c', 'pm18a', 'pm2', 'pm20', 'pm4', 'pm40', 'pmz',
  'polk', 'pp10', 'pp20', 'pp21', 'pp30', 'ppk',
  'pr1', 'pr2', 'prom', 'pru', 'pru1', 'pru2', 'prun', 'prun1', 'prun2', 'pwr',
  'pyg', 'pygm', 'pygmy', 'skt', 'skyt', 'snt',
  'st2', 'st26', 'st30', 'star', 'stpk',
  'tp', 'tp1', 'tp2', 'tp3', 'un2', 'unic', 'unic2', 'wn', 'xan', 'xann',
  // eagleplayer.conf names missing above
  '!pm!', '40a', '40b', '41a', '50a', '60a', '61a', 'avp', 'db', 'gray', 'hrt!', 'mdst', 'mw', 'noisepacker2',
  'noisepacker3', 'snt!', 'lion', 'thx',
]);

/** HivelyTracker formats — these have a dedicated WASM replayer, don't route to UADE */
export const HIVELY_EXTENSIONS = new Set(['ahx', 'hvl']);

/** Amiga formats that use prefix-based naming (e.g. cust.songname, mdat.songname).
 *  Must match UADE_ONLY_PREFIXES in UADEPrefixParsers.ts + TFMX/BP/Custom variants. */
const AMIGA_PREFIXES = new Set([
  // CustomMade / Delitracker Custom
  'cus', 'cust', 'custom',
  // TFMX and variants
  'mdat', 'smpl', 'tfhd1.5', 'tfhd7v', 'tfhdpro', 'tfmx1.5', 'tfmx7v', 'tfmxpro',
  // SoundMon / BPSoundMon
  'bp', 'smod',
  // DaveLowe
  'dl', 'dlw',
  // FutureComposer-BSI
  'bfc', 'bsi', 'fc-bsi',
  // ArtAndMagic, AMOS, Sierra-AGI
  'aam', 'abk', 'agi',
  // AshleyHogg, ActionAmics, BeathovenSynth
  'ah', 'ast', 'bss', 'bvs',
  // ChipTracker, CoreDesign
  'chip', 'cba', 'cd',
  // DynamicSynth, DariusZendeh
  'dns', 'dz', 'mkiio',
  // EarAche, EMS
  'ea', 'ems', 'emsv6',
  // ForgottenWorlds, FredMon, FuturePlayer2
  'fw', 'fredmon', 'fp2',
  // HowieDavies, MajorTom
  'hd', 'hn', 'thn', 'mtp2', 'arp',
  // JochenHippel
  'hip', 'mcmd', 'sog',
  // MarkII, MusiclineEditor
  'mk2', 'mkii', 'ml',
  // MaxTrax, Silmarils
  'mxt', 'mxtx', 'mok', 'sil',
  // NoiseTracker, NTSP, PaulSummers, Pokeynoise
  'nt', 'ntsp', 'psum', 'pn',
  // RiffRaff, SeanConnolly, RobHubbardST, RonKlaren
  'riff', 's-c', 'scn', 'sc2', 'rhst', 'rho', 'rkl',
  // SonicArranger variants
  'sa-p', 'lion', 'sa_old', 'sas',
  // SCUMM, SynthDream, SoundProgramming, SoundImages
  'scumm', 'sdr', 'spl', 'tw',
  // SUN-Tronic, SynTracker, StoneTracker
  'sun', 'synmod', 'st',
  // TimFollin, AHX-thx, TomyTracker, VoodooSupreme
  'tf', 'thx', 'tomy', 'vss',
  // tfmx1.5 and tfhd1.5, cut at the dot
  'tfmx1', 'tfhd1',
  // MIDI-Loriciel; a file ending in .midi is a Standard MIDI file
  'midi',
]);

/** Extensions other players own: "star.xm" is an XM, not a StarTrekker song named "xm". */
const PC_EXTENSIONS = new Set([
  '667', '669', 'amf', 'dmf', 'dsm', 'dtm', 'etx', 'far', 'gdm', 'imf', 'it', 'itp', 'j2b', 'mdl', 'mid', 'midi',
  'mmd0', 'mmd1', 'mmd2', 'mmd3', 'mo3', 'mptm', 'mt2', 'mtm', 'nst', 'plm', 'psm', 'rtm', 's3m', 'stk', 'stm', 'stp',
  'stx', 'uax', 'ult', 'umx', 'wow', 'xm', 'xmf',
]);

/** Check if a filename should use UADE (Amiga formats) vs libopenmpt (PC formats) */
export function isAmigaFormat(filename: string): boolean {
  const lower = filename.toLowerCase();
  const ext = lower.split('.').pop() ?? '';
  if (HIVELY_EXTENSIONS.has(ext)) return false; // handled by Hively renderer
  if (AMIGA_EXTENSIONS.has(ext)) return true;
  // Amiga files carry the format in front (cust.songname, dw.songname), as UADE reads them.
  const prefix = lower.split('.')[0];
  return AMIGA_PREFIXES.has(prefix) || (lower.includes('.') && AMIGA_EXTENSIONS.has(prefix) && !PC_EXTENSIONS.has(ext));
}
