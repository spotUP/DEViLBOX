/**
 * Which registry keys are one format, and what Modland calls a format.
 *
 * FORMAT_REGISTRY has second entries for formats another entry already detects,
 * mostly single UADE prefixes ("bsi." and "bfc." beside FutureComposer-BSI).
 * Counting by key made the jukebox list those formats twice.
 */

/**
 * Second key -> the key of the same format. Evidence for a pair is one of:
 * UADE gives both prefixes to one player (third-party/uade-3.05/eagleplayer.conf),
 * both keys test the same file marker, or the prefix belongs to no UADE player
 * and no known file, so only the label remains and it names the other key's format.
 * Keys with a UADE player of their own (uade_tfmx1_5, uade_tfmx7v, uade_lion...)
 * are separate formats and do not belong here.
 */
const SAME_FORMAT: Readonly<Record<string, string>> = {
  // One UADE player for both prefixes.
  uade_thx: 'hvl',
  uade_abk: 'amosMusicBank',
  uade_arp: 'majortom', uade_hn: 'majortom', uade_thn: 'majortom', uade_mtp2: 'majortom',
  uade_bfc: 'fcBsi', uade_bsi: 'fcBsi', uade_fc_bsi: 'fcBsi',
  uade_cust: 'uade_cus', uade_custom: 'uade_cus',
  uade_mkiio: 'uade_dz',
  uade_fw: 'forgottenWorlds',
  uade_mok: 'silmarils', uade_sil: 'silmarils',
  uade_sog: 'uade_hip',
  uade_sa_p: 'sonicArranger', uade_sa_old: 'sonicArranger',
  uade_mg: 'earAche',
  uade_st: 'uade_synmod',
  uade_sun: 'suntronic',
  uade_tw: 'tonyWilliams',
  uade_tfmxpro: 'tfmx',
  martinWalker: 'activisionPro',
  // Both test the marker MSOB.
  medley: 'uade_mso',
  // Both test the marker "ISM!V1.2"; inStereoAmbiguous then tells 1.0 from 2.0 by the bytes.
  inStereo1: 'inStereoAmbiguous',
  // Prefix with no UADE player and no file on Modland.
  uade_ntsp: 'ntsp',
  uade_mxt: 'maxTrax', uade_mxtx: 'maxTrax',
  uade_ah: 'ashleyHogg',
  uade_cd: 'coreDesign',
  uade_ins: 'inStereoAmbiguous',
  uade_psum: 'paulSummers',
  uade_rhst: 'robHubbardST',
  uade_rkl: 'ronKlaren',
  uade_tomy: 'tomyTracker',
  uade_bvs: 'beathoven',
  uade_dlw: 'daveLowe',
  uade_fp2: 'futurePlayer',
  uade_fredmon: 'fred',
  uade_sc2: 'seanConnolly',
  uade_nt: 'nst',
  uade_chip: 'kris',
  uade_cba: 'chuckBiscuits',
};

/** The one key that stands for this format. */
export const canonicalFormatKey = (key: string): string => SAME_FORMAT[key] ?? key;

/**
 * Modland's own format name, for the formats with no local song. A format left
 * out here has no song the jukebox can offer (checked 2026-12-19 against Modland's
 * format list, extensions and file names). Two of those are unproven, not absent:
 * `nst` and `stk` songs may sit among the .mod files of Modland's "Soundtracker".
 */
export const MODLAND_FORMAT: Readonly<Record<string, string>> = {
  axs: 'AXS',
  bladePacker: 'Unique Development',
  buz: 'Buzzic 2',
  easyTrax: 'EasyTrax',
  fmp: 'FM sound driver (FMP)',
  // ICE.md: SoundTracker 2.6, marker "MTN".
  iceTracker: 'Soundtracker 2.6',
  kris: 'Chiptracker',
  laxity: 'Powertracker',
  magneticFieldsPacker: 'Magnetic Fields Packer',
  mikeDavies: 'Mike Davies',
  mo3: 'MO3',
  monotone: 'Monotone',
  novoTradePacker: 'NovoTrade Packer',
  piece: 'PiECE music driver',
  // "the drainer.ptm" there has the name of our local FORM/MODL song.
  pt36: 'Protracker IFF',
  qsf: 'Capcom Q-Sound Format',
  uade_dz: 'Darius Zendeh',
  uade_hip: 'Hippel',
  uade_lion: 'Lionheart',
  uade_tfmx1_5: 'TFMX', uade_tfmx7v: 'TFMX',
  xmf: 'Astroidea XMF',
  zxtune: 'Spectrum',
};

/**
 * The one song to open, for a format whose Modland folder also holds other
 * variants. UADE's own test (tfmxtest, amifilemagic.c) names the variant of our
 * local copy of each song; the folder itself does not tell them apart.
 */
export const MODLAND_SONG: Readonly<Record<string, string>> = {
  uade_tfmx1_5: 'pub/modules/TFMX/Chris Huelsbeck/mdat.danger freak',
  uade_tfmx7v: 'pub/modules/TFMX/Chris Huelsbeck/mdat.turrican 3 intro',
};
