/**
 * Which files beside a module belong WITH it.
 *
 * A two-file Amiga format is one module plus the file its player asks the
 * host for by name at init (DTP_ExtLoad — 42 of UADE's players). If that
 * file is absent the player dies in a way indistinguishable from "this
 * format is broken". DEViLBOX answered the question three different ways
 * depending on how the module arrived: a rich rule table in the MCP server,
 * a four-pair table in the file browser, nothing at all for a drag-drop.
 * Reported 2026-09-22 from a seven-song test: only TFMX loaded, and only when
 * both files were dropped by hand.
 *
 * This is the one answer. Pure over NAMES: the caller lists the directory
 * however it can (disk, manifest, server API, the files in a folder drop)
 * and fetches what comes back.
 *
 * Four shapes, in the order they are tried — tune-specific first:
 *
 *   1. shared stem, role first or last   mdat.<tune> + smpl.<tune>,
 *                                         dns.<tune> + smp.<tune>,
 *                                         <tune>.sng + <tune>.ins
 *   2. suffixed                           popelich-brutalo.adsc + …adsc.as
 *   3. named special cases                <base>.sdata, .kh + songplay,
 *                                         .sci + <3>patch.003
 *   4. sample subdirectories              instr/, Instruments/, Samples/
 *   5. shared bank                        smp.set — one file for every tune
 *                                         in the directory
 *
 * Two guards, each of which cost real time elsewhere (Up Rough, 2026-09-22):
 *
 *   * A companion never carries the module's own role. With `dns` not known
 *     as a role word the stem of `dns.starball title` collapsed to `dns`,
 *     every other dns.* SONG matched it, four unrelated tunes were embedded
 *     and the real sample bank left out. A confident wrong answer.
 *   * A shared bank is only shared when the tune has nothing of its own —
 *     `sdr.nobuddiesland end 2` owns `smp.nobuddiesland end 2` and must not
 *     take `smp.set`; `sdr.monsterbusiness 5` owns nothing and must.
 */
import { isRichardJosephSong } from './formats/RichardJosephDetect';
import { isIffSmusHeader } from './formats/IffSmusDetect';
import { mdxPdxNameFromHead } from './formats/MDXPdxName';

/**
 * Words that mark one half of a multi-file format rather than the tune.
 * Up Rough's set, plus every prefix and extension the MCP server's old rule
 * table knew. Lower case.
 */
export const ROLE_WORDS: ReadonlySet<string> = new Set([
  // TFMX
  'mdat', 'smpl', 'tfmx', 'tfx',
  // StoneTracker: SPM.<tune> song + SPS.<tune> samples (Aminet stonefree2 ships both halves)
  'spm', 'sps',
  // assorted trackers
  'sng', 'ins', 'instr', 'smp', 'samples', 'sdata', 'song', 'snd',
  // DynamicSynthesizer, SynthDream, SynthPack, AudioSculpture
  'dns', 'sdr', 'osp', 'adsc',
  // Richard Joseph Player: RJP.<tune> + SMP.<tune>, else SMP.set (eagleplayer Prefix 'RJP.', SampleName 'SMP.set')
  'rjp',
  // Quartet ST: QTS.<tune> + SMP.<tune>, else SMP.set (UADE opens '/uade/SMP.<tune>' then '/uade/SMP.set')
  'qts',
  // Quartet: QPA.<tune> + SMP.<tune>, else SMP.set (eagleplayer ExtLoad; nuade qt_module.c read_sample_set)
  'qpa',
  // Dirk Bialluch: TPU.<tune> + SMP.<tune> (player binary opens 'SMP.' + tune name)
  'tpu',
  // the server's prefix pairs
  'jpn', 'jpnd', 'jp', 'jpo', 'jpold', 'thm', 'mfp', 'sjs', 'max', 'mcr', 'mcs', 'midi',
  // the server's extension pairs and suffixes
  'dum', '4v', 'set', 'kh', 'nt', 'l', 'n', 'sci',
]);

/**
 * What a module of a given role expects beside it. Used for the lone-file
 * prompt: "this is a TFMX module — also drop smpl.<tune>". A role that maps
 * to `smp.set` wants the shared bank; one that maps to `'.as'` wants its own
 * name plus that suffix.
 */
export const EXPECTED_PARTNER: Readonly<Record<string, string[]>> = {
  mdat: ['smpl'], smpl: ['mdat'], tfmx: ['smpl'], tfx: ['smpl'],
  spm: ['sps'], sps: ['spm'],
  rjp: ['smp', 'smp.set'], qts: ['smp', 'smp.set'], qpa: ['smp', 'smp.set'], dns: ['smp'], sdr: ['smp', 'smp.set'], osp: ['smp.set'], tpu: ['smp'],
  jpn: ['smp'], jpnd: ['smp'], jp: ['smp'], jpo: ['smp'], jpold: ['smp'], thm: ['smp'], mfp: ['smp'], sjs: ['smp'], max: ['smp'],
  mcr: ['mcs'], mcs: ['mcr'], midi: ['smpl'],
  sng: ['ins'], dum: ['ins'], '4v': ['set'],
  adsc: ['.as'], kh: ['songplay'], sci: ['patch.003'],
};

/**
 * Directory names that hold instruments or samples, never songs (shape 4).
 * `instrumente` is Appetizer's German `instruments/` beside its `lieder/`.
 * A song index skips what sits in them even when no module beside them
 * claims it - orphaned `instr/` and `instruments/` copies in the corpus.
 */
export const SAMPLE_DIR_NAMES: ReadonlySet<string> = new Set(['instr', 'instruments', 'instrumente', 'samples']);

/** Whether `relPath` (any depth, `/`-separated) passes through a sample directory. */
export function isInSampleDirectory(relPath: string): boolean {
  const parts = relPath.split('/');
  return parts.slice(0, -1).some((d) => SAMPLE_DIR_NAMES.has(d.toLowerCase()));
}

/** Documents, pictures, backups and Workbench icons. `.instr` is a Sonix instrument; no registry entry plays one as a song. */
const NON_SONG_EXTENSIONS: ReadonlySet<string> = new Set(['.json', '.md', '.txt', '.png', '.jpg', '.jpeg', '.webp', '.html', '.instr', '.bak', '.info']);

/** Whether `name` is a hidden file or carries an extension that never holds a song. */
export function isDocumentFile(name: string): boolean {
  const dot = name.lastIndexOf('.');
  return name.startsWith('.') || (dot > 0 && NON_SONG_EXTENSIONS.has(name.slice(dot).toLowerCase()));
}

/**
 * Files that sit in a song directory but are not songs. The DefleMask corpus
 * holds only `.dmf` modules; its folders also carry wavetable (`.dmw`), FM
 * patch (`.fdm`) and archive (`.zip`) assets that no format claims. The song
 * index offered them as an undetected row ("deflemask / CrazySoundEnginer" =
 * four zips) and the jukebox could not load it (2026-10-06).
 * `relPath` is `/`-separated, relative to public/data/songs.
 */
export function isNonSongAsset(relPath: string): boolean {
  const lower = relPath.toLowerCase();
  if (/\.(dmw|dmp)$/.test(lower)) return true;
  // Office/PDF documents ride along in rip sets (nsf/!Composer Notes!.doc, !NSF MASTER LIST!.xls): notes, never songs.
  if (/\.(docx?|xlsx?|pdf|rtf)$/.test(lower)) return true;
  // Audio recordings (nsf/Family Trainer - Aerobics Studio Sample 1.wav) are samples or renders, never a tracker song.
  if (/\.(wav|flac|mp3)$/.test(lower)) return true;
  // NES DPCM samples (nsf/!DPCM Sample Collection!/*.dmc) share .dmc with Atari Delta Music Composer; no Atari module lives in the NES set.
  if (lower.startsWith('nsf/') && lower.endsWith('.dmc')) return true;
  // Damaged IFF SMUS save: its four instrument names are blanked, so it can never open (owner 2026-12-13). File stays on disk.
  if (lower === 'appetizer/lieder/klassik spino.b)') return true;
  // Truncated Sonix zips (unzip -t fails), so they can never open (owner 2026-12-13). Files stay on disk.
  if (/^sonix-music-driver\/.*\/smus\.(mmhasami|rocket_ranger_sx(to|wn|zp))\.zip$/.test(lower)) return true;
  // Unknown DOS game-driver format, no player (owner 2026-12-13; thoughts/shared/research/2026-12-13-karl-morton-mus-identify.md). Files stay on disk.
  if (/^karl-morton\/(boogie|comic|doink)\.mus$/.test(lower)) return true;
  return lower.startsWith('deflemask/') && !lower.endsWith('.dmf');
}

/**
 * True when an AmigaOS icon (`<file>.info`, DiskObject) marks its file as a
 * Workbench program (do_Type WBTOOL = 3 at byte 0x30): the editor binary a
 * rip set ships beside its songs (appetizer/Appetizer), never a song itself.
 */
export function isWorkbenchToolIcon(info: Uint8Array): boolean {
  return info.length > 0x30 && info[0] === 0xe3 && info[1] === 0x10 && info[0x30] === 3;
}

/** The shared sample bank SynthDream and SynthPack keep per directory. */
export const SHARED_BANK = 'smp.set';

/** The shared bank in either naming form: `smp.set` (prefix) or `set.smp` (extension). */
export function isSharedBank(name: string): boolean {
  const n = lower(name.split('/').pop() ?? name);
  return n === SHARED_BANK || n === 'set.smp';
}

/**
 * Cap on SIBLING matches — a wrong stem can sweep a whole directory of other
 * songs, and sixteen is more than any two-file format wants.
 *
 * NOT applied to a sample subdirectory. Those files ARE the instrument set:
 * ZoundMonitor's Samples/ holds 51 files for six tunes, and a collector that
 * counted them staged the first sixteen alphabetically, which was usually
 * not the ones the song referenced — it died exactly like a missing
 * companion (Up Rough, 2026-09-22). A subdirectory is bounded only against
 * a pathological listing.
 */
export const MAX_COMPANIONS = 16;
export const MAX_SUBDIR_FILES = 1023; // nuade-wasm NW_FILES_MAX 1024 minus the song

export interface CompanionListing {
  /** Basenames in the module's own directory. May include the module. */
  siblings: string[];
  /** Listings of subdirectories of the module's directory, keyed by the name as listed. */
  subdirs?: Record<string, string[]>;
  /** Basenames of a `Samples/` directory beside the module's DIRECTORY (ZoundMonitor keeps it one level up). */
  parentSamples?: string[];
  /** That directory's name as listed when it is not `Samples` (matched case-insensitively). */
  parentSamplesDir?: string;
  /** An instrument directory beside the module's DIRECTORY, as listed (Appetizer: `lieder/` songs, `instrumente/` 8SVX). */
  parentInstruments?: { dir: string; files: string[] };
}

export interface CompanionResolution {
  /**
   * Names to REGISTER, tune-specific first — the paths the 68k player will
   * open, relative to the module (`smpl.jaguar`, `instr/perc1.x`,
   * `Samples/electom`).
   */
  companions: string[];
  /**
   * Where to READ each one, relative to the module's directory, when that
   * differs from the registered name. ZoundMonitor's `Samples/` can sit
   * beside the song's DIRECTORY: registered as `Samples/electom` (what the
   * replayer opens), read from `../Samples/electom`.
   */
  sources: Record<string, string>;
  /** True when the shared bank was taken because the tune owns nothing. */
  usedSharedBank: boolean;
}

export interface NameParts {
  /** The part that identifies the TUNE. Lower case. */
  stem: string;
  /** The role word, if the name carries one. Lower case. */
  role: string | null;
}

/** Split a basename into the tune part and the role part. */
export function splitName(name: string): NameParts {
  const base = name.split('/').pop() ?? name;
  const dot = base.indexOf('.');
  if (dot < 0) return { stem: base.toLowerCase(), role: null };
  const head = base.slice(0, dot).toLowerCase();
  const tail = base.slice(dot + 1).toLowerCase();
  // role-first: mdat.jaguar
  if (ROLE_WORDS.has(head)) return { stem: tail, role: head };
  // role-last: jaguar.smpl
  if (ROLE_WORDS.has(tail)) return { stem: head, role: tail };
  const last = base.lastIndexOf('.');
  return { stem: base.slice(0, last).toLowerCase(), role: null };
}

/** The part that identifies the tune rather than the role. */
export function stemOf(name: string): string {
  return splitName(name).stem;
}

/**
 * The name a companion takes beside a module re-saved as `moduleName`: a role-word half of a stem pair
 * (`smpl.jaguar`, `jaguar.smp`) gets the module's stem in the same position (`smpl.<tune>`), so the pair still
 * resolves. A shared bank, a subdirectory file, or a module name with no role word keeps its name.
 */
export function companionNameFor(companion: string, moduleName: string): string {
  const base = companion.split('/').pop() ?? companion;
  const mod = moduleName.split('/').pop() ?? moduleName;
  if (base !== companion || isSharedBank(base) || splitName(base).role === null || splitName(mod).role === null) return companion;
  const modDot = mod.indexOf('.');
  const modRoleFirst = ROLE_WORDS.has(lower(mod.slice(0, modDot)));
  const stem = modRoleFirst ? mod.slice(modDot + 1) : mod.slice(0, modDot);
  const dot = base.indexOf('.');
  return ROLE_WORDS.has(lower(base.slice(0, dot))) ? `${base.slice(0, dot)}.${stem}` : `${stem}.${base.slice(dot + 1)}`;
}

function lower(s: string): string { return s.toLowerCase(); }

/**
 * One folder's names, looked up instead of scanned. Every question the shapes below ask ("who shares my stem",
 * "is X.sdata here") is a map lookup: a scan per question per module made a whole-folder pass quadratic, 26 s of
 * blocked page for the 5189 songs of songs/nsf (2026-12-23). Lists keep the listing's order.
 */
interface SiblingIndex {
  names: ReadonlySet<string>;
  /** First sibling with this lower-case name. */
  find(want: string): string | undefined;
  byStem: ReadonlyMap<string, { name: string; role: string | null }[]>;
  /** Siblings named `<key>.<anything>`, key in lower case. */
  byDottedPrefix: ReadonlyMap<string, string[]>;
  banks: string[];
  /** Siblings whose name matches `re`, filtered once per pattern. */
  matching(re: RegExp): string[];
}

function indexSiblings(siblings: string[]): SiblingIndex {
  const byLower = new Map<string, string>();
  const byStem = new Map<string, { name: string; role: string | null }[]>();
  const byDottedPrefix = new Map<string, string[]>();
  const push = <T>(map: Map<string, T[]>, key: string, value: T): void => {
    const list = map.get(key);
    if (list) list.push(value); else map.set(key, [value]);
  };
  for (const name of siblings) {
    const low = lower(name);
    if (!byLower.has(low)) byLower.set(low, name);
    const { stem, role } = splitName(name);
    push(byStem, stem, { name, role });
    for (let dot = low.indexOf('.'); dot >= 0; dot = low.indexOf('.', dot + 1)) push(byDottedPrefix, low.slice(0, dot), name);
  }
  const matched = new Map<string, string[]>();
  return {
    names: new Set(siblings),
    find: (want) => byLower.get(want),
    byStem,
    byDottedPrefix,
    banks: siblings.filter(isSharedBank),
    matching(re) {
      const known = matched.get(re.source);
      if (known) return known;
      const found = siblings.filter((n) => re.test(n));
      matched.set(re.source, found);
      return found;
    },
  };
}

/**
 * Shape 1: a sibling with the same stem and a DIFFERENT role word.
 * The candidate must carry a role word — two songs that merely share a name
 * (`foo.mod`, `foo.xm`) are not companions.
 */
function sharedStem(module: NameParts, moduleName: string, siblings: SiblingIndex): string[] {
  const out: string[] = [];
  for (const { name: s, role } of siblings.byStem.get(module.stem) ?? []) {
    if (lower(s) === lower(moduleName)) continue;
    if (isSharedBank(s)) continue;   // shape 5, decided last
    if (role === null) continue;
    if (module.role !== null && role === module.role) continue;   // guard 1
    out.push(s);
  }
  return out;
}

/** Shape 2: the module's own name plus another extension. */
function suffixed(moduleName: string, siblings: SiblingIndex): string[] {
  return siblings.byDottedPrefix.get(lower(moduleName)) ?? [];
}

/**
 * The shared bank an Infogrames tune falls back to: its own name without the
 * last letter (`bob4e` -> `bob4`). Null for a one-letter name. One rule for the
 * resolver and for the lone-file prompt.
 */
function infogramesBankStem(stem: string): string | null {
  return stem.length > 1 ? stem.slice(0, -1) : null;
}

/** Shape 3: the named special cases the server carried. */
function specialCases(moduleName: string, { find }: SiblingIndex): string[] {
  const out: string[] = [];
  const name = lower(moduleName);
  const dot = name.lastIndexOf('.');
  if (dot > 0) {
    const sdata = find(name.slice(0, dot) + '.sdata');
    if (sdata && lower(sdata) !== name) out.push(sdata);
  }
  // EdLib D01: the Sound Blaster samples lie in the .s01 beside the song.
  if (name.endsWith('.d01')) {
    const samples = find(name.slice(0, -4) + '.s01');
    if (samples) out.push(samples);
  }
  if (name.endsWith('.kh') || name.startsWith('kh.')) {
    const songplay = find('songplay');
    if (songplay) out.push(songplay);
  }
  // Infogrames: the player asks for '<tune>.ins' and, missing it, for the
  // shared bank named without the tune's last letter - bob4e.dum loads
  // '/uade/bob4e.ins' then '/uade/bob4.ins' (Modland ships bob4.ins for the set).
  // Both naming forms (`bob4.ins`, `ins.bob4`) are taken, like every other role.
  if (name.endsWith('.dum')) {
    const stem = name.slice(0, -4);
    const ownIns = find(stem + '.ins') ?? find('ins.' + stem);
    const bank = infogramesBankStem(stem);
    if (!ownIns && bank) {
      const shared = find(bank + '.ins') ?? find('ins.' + bank);
      if (shared) out.push(shared);
    }
  }
  if (name.endsWith('.sci')) {
    const patch = find(name.slice(0, 3) + 'patch.003');
    if (patch) out.push(patch);
  }
  // Wanted Team: both eagleplayers read their replay code from a file that
  // ships WITH the module, under one fixed name, and both readmes say so in
  // the same words — "must be called 'WantedTeam.bin' and must be stored in
  // the same directory as the module"
  // (uade-3.05/amigasrc/players/wanted_team/*/EP_*.readme).
  //
  // Named here and not in EXPECTED_PARTNER because that table's entries are
  // PREFIXES joined to the tune name; this one is a constant, like songplay.
  if (name.startsWith('jo.') || name.startsWith('pat.') ||
      name.endsWith('.jo') || name.endsWith('.pat')) {
    const wanted = find('wantedteam.bin');
    if (wanted) out.push(wanted);
  }
  // Ken's Digital Music: every .kdm plays its instruments from one bank,
  // waves.kwv, in the song's directory (Ken Silverman's KDM player loads it by
  // that fixed name). A constant like WantedTeam.bin.
  if (name.endsWith('.kdm')) {
    const waves = find('waves.kwv');
    if (waves) out.push(waves);
  }
  // Drum Traker: every .dtl plays its sounds from Drum Blaster's one library, DB.LIB, in the song's directory.
  if (name.endsWith('.dtl')) {
    const lib = find('db.lib');
    if (lib) out.push(lib);
  }
  return out;
}

/** Shape 4: sample subdirectories, relative paths preserved. */
function subdirectories(moduleName: string, listing: CompanionListing, sources: Record<string, string>, head?: Uint8Array): string[] {
  const out: string[] = [];
  const name = lower(moduleName);
  const subdirs = listing.subdirs ?? {};
  const dirNamed = (want: string): [string, string[]] | undefined => {
    for (const [dir, files] of Object.entries(subdirs)) {
      if (lower(dir) === want) return [dir, files];
    }
    return undefined;
  };
  // SunTronic keeps its instruments in instr/*.x; any module may own one.
  const instr = dirNamed('instr');
  if (instr) for (const f of instr[1]) if (f.endsWith('.x')) out.push(`${instr[0]}/${f}`);
  // Sonix / smus / tiny keep them in Instruments/; Appetizer (`.song`, IFF
  // SMUS) in a German `instrumente/` beside the song's directory (`lieder/`).
  // By content too: Appetizer saves under any name (`Klassik SPINO.b)`).
  if (/\.(smus|snx|tiny|song)$|^(smus|snx|tiny)\./.test(name) || (head && isIffSmusHeader(head))) {
    // Sonix names instruments freely: `.instr`, `.ss`, or no extension at
    // all (CREATION/Instruments/LEDchord). Anything else in there is
    // Workbench litter (`.info`).
    const isInstrument = (f: string) => !f.startsWith('.') && (!f.includes('.') || /\.(instr|ss)$/i.test(f));
    const instruments = dirNamed('instruments') ?? dirNamed('instrumente');
    if (instruments) {
      for (const f of instruments[1]) if (isInstrument(f)) out.push(`${instruments[0]}/${f}`);
    } else if (listing.parentInstruments) {
      const { dir, files } = listing.parentInstruments;
      for (const f of files) {
        if (!isInstrument(f)) continue;
        out.push(`${dir}/${f}`);
        sources[`${dir}/${f}`] = `../${dir}/${f}`;
      }
    }
  }
  // ZoundMonitor .sng: Samples/ beside the song, or beside the song's directory.
  // Modland names some songs without an extension (AJ/AJSong/AJSong + samples/).
  if (name.endsWith('.sng') || !name.includes('.')) {
    const samples = dirNamed('samples');
    if (samples) {
      for (const f of samples[1]) if (!f.startsWith('.')) out.push(`${samples[0]}/${f}`);
    } else if (listing.parentSamples) {
      for (const f of listing.parentSamples) {
        if (f.startsWith('.')) continue;
        out.push(`Samples/${f}`);
        sources[`Samples/${f}`] = `../${listing.parentSamplesDir ?? 'Samples'}/${f}`;
      }
    }
  }
  return out;
}

/**
 * Shape 5: the shared bank — only when the tune owns nothing (guard 2), and
 * only when no OTHER sibling carries the module's stem, which would mean a
 * tune-specific companion exists that the rules above failed to name.
 */
function sharedBank(module: NameParts, moduleName: string, siblings: SiblingIndex, ownFound: boolean): string | null {
  if (ownFound) return null;
  if (isSharedBank(moduleName)) return null;
  const bank = siblings.banks[0];
  if (!bank) return null;
  for (const { name: s } of siblings.byStem.get(module.stem) ?? []) {
    if (lower(s) !== lower(moduleName) && !isSharedBank(s)) return null;
  }
  return bank;
}

function dedupe(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const key = lower(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/** The companions a module should be registered with, tune-specific first. `head`: the module's first bytes, when held, for formats known by content (IFF SMUS). */
export function resolveCompanions(moduleName: string, listing: CompanionListing, head?: Uint8Array): CompanionResolution {
  return resolveIndexed(moduleName, listing, indexSiblings(listing.siblings), head);
}

/** `resolveCompanions` with the folder's index in hand: a whole-folder pass builds it once. */
function resolveIndexed(moduleName: string, listing: CompanionListing, siblings: SiblingIndex, head?: Uint8Array): CompanionResolution {
  const module = splitName(moduleName);
  const sources: Record<string, string> = {};
  const ownSiblings = dedupe([
    ...sharedStem(module, moduleName, siblings),
    ...suffixed(moduleName, siblings),
    ...specialCases(moduleName, siblings),
  ]).slice(0, MAX_COMPANIONS);
  const ownSubdirs = dedupe(subdirectories(moduleName, listing, sources, head)).slice(0, MAX_SUBDIR_FILES);
  const own = dedupe([...ownSiblings, ...ownSubdirs]);
  const bank = sharedBank(module, moduleName, siblings, own.length > 0);
  const companions = bank ? [...own, bank] : own;
  // MusicMaker: the song `<tune>.sdata` keeps its instruments in `<tune>.i`
  // (unpacked) or `<tune>.ip` (packed). The player picks the codec by the
  // name it finds (MusicMaker4/8.asm Loadexternal: `.i` first, then `.ip`),
  // so the file keeps its own name: handing `.ip` bytes over as `.i` made the
  // player read packed codes as raw samples (moveback sounded wrong,
  // 2026-10-05). The editor's side files (`.ip.n` names, `.ip.l` list) belong
  // to the song too.
  const mm = /^(.*)\.sdata$/i.exec(moduleName);
  if (mm) {
    const stem = mm[1].toLowerCase();
    for (const n of listing.siblings) {
      const lower = n.toLowerCase();
      const own = lower === `${stem}.i` || lower === `${stem}.ip` || lower.startsWith(`${stem}.i.`) || lower.startsWith(`${stem}.ip.`);
      if (own && !companions.includes(n)) companions.push(n);
    }
  }
  // Paul Robotham: the player opens `<song>.SSD`; collections ship one shared
  // bank per game (`mdtest.ssd` beside every Dawn Patrol `.dat`). With exactly
  // one `.ssd` in the folder and no per-song one, register it under the name
  // the player asks for (2026-10-05).
  const pr = /^(.*)\.dat$/i.exec(moduleName);
  if (pr) {
    const asked = `${pr[1]}.SSD`;
    const own = siblings.find(asked.toLowerCase());
    const banks = siblings.matching(/\.ssd$/i);
    if (!own && banks.length === 1 && !companions.includes(asked)) { companions.push(asked); sources[asked] = banks[0]; }
  }
  // Euphony (FM Towns): the song's header names an FM voice bank (`<name>.fmb`)
  // and a PCM bank (`<name>.pmb`) the player opens beside it (eupplay.cpp).
  // The name lives in the file, not its name, so every bank in the folder
  // goes along and the player picks by the header (modland keeps one song
  // per folder with its banks: Euphony/Aya/Mondschein/ fmtone2.fmb piano.pmb).
  if (/\.eup$/i.test(moduleName)) {
    for (const n of siblings.matching(/\.(fmb|pmb)$/i)) {
      if (!companions.includes(n)) companions.push(n);
    }
  }
  // GSF (Game Boy Advance): the song's `_lib` tag, at the file's end, names the library its set shares; the parser
  // picks by the tag, like the Euphony banks above.
  if (/\.(mini)?gsf$/i.test(moduleName)) {
    for (const n of siblings.matching(/\.gsflib$/i)) {
      if (!companions.includes(n)) companions.push(n);
    }
  }
  // MDX (X68000): the header names the PDX sample bank mdxmini loads for the ADPCM tracks. With the header in
  // hand only that one goes along; without it (a drop hands no bytes) every .pdx does and the importer picks by
  // the header, like the Euphony banks above.
  if (/\.mdx$/i.test(moduleName)) {
    const want = head ? mdxPdxNameFromHead(head).toLowerCase() : '';
    for (const n of want ? listing.siblings.filter((s) => s.toLowerCase() === want) : siblings.matching(/\.pdx$/i)) {
      if (!companions.includes(n)) companions.push(n);
    }
  }
  // Behringer TD-3: X.seq / X.sqs holds only steps; its 303 sound (knobs + effects) rides in X.dbi beside it.
  // Optional: a lone .seq opens with the default DB-303, so expectedCompanionNames does not ask for it.
  const td3 = /^(.*)\.(seq|sqs)$/i.exec(moduleName.split('/').pop() ?? moduleName);
  if (td3) {
    const want = `${td3[1]}.dbi`.toLowerCase();
    const dbi = siblings.find(want);
    if (dbi && !companions.includes(dbi)) companions.push(dbi);
  }
  // Ken Silverman's AdLib songs play the instruments of insts.dat beside them. Optional like the .dbi: the player has the standard file built in.
  if (/\.ksm$/i.test(moduleName)) {
    const insts = siblings.find('insts.dat');
    if (insts && !companions.includes(insts)) companions.push(insts);
  }
  const kept = new Set(companions);
  for (const key of Object.keys(sources)) if (!kept.has(key)) delete sources[key];
  return { companions, sources, usedSharedBank: bank !== null };
}

/**
 * Turn a flat list of paths relative to the module (what a folder drop or a
 * recursive listing gives) into the listing the resolver reads: top-level
 * names as siblings, one level of subdirectories by name.
 */
export function listingFromRelativePaths(relativePaths: string[]): CompanionListing {
  const siblings: string[] = [];
  const subdirs: Record<string, string[]> = {};
  for (const rel of relativePaths) {
    const slash = rel.indexOf('/');
    if (slash < 0) { siblings.push(rel); continue; }
    const dir = rel.slice(0, slash);
    const rest = rel.slice(slash + 1);
    if (rest.includes('/')) continue;   // deeper than one level: no shape lives there
    (subdirs[dir] ??= []).push(rest);
  }
  return { siblings, subdirs };
}

/**
 * A Modland directory as the resolver reads it: the siblings, plus the sample
 * subdirectories a shape can live in (`instr/`, and `Samples/` when a `.sng`
 * is listed). `list(dir)` returns basenames and is the only IO. Sonix's
 * `Instruments/` is listed only when `withInstruments` is set: the app fetches
 * it selectively (a shared author folder holds 100+ files and trips the
 * proxy's rate limit), the MCP server takes it whole.
 * The app (modlandApi) and the MCP server both build their listing here.
 */
export async function modlandListing(
  dir: string,
  list: (dir: string) => Promise<string[]>,
  opts: { withInstruments?: boolean } = {},
): Promise<CompanionListing | null> {
  const base = dir.replace(/\/+$/, '');
  const siblings = await list(base);
  if (siblings.length === 0) return null;
  const subdirs: Record<string, string[]> = {};
  const wanted = ['instr'];
  if (opts.withInstruments) wanted.push('Instruments');
  // Zound Monitor: a .sng, or an extensionless song beside its own samples/ (AJ/AJSong/AJSong), as listed.
  const listed = siblings.find((n) => n.toLowerCase() === 'samples');
  const samplesDir = listed ?? 'Samples';
  const zoundMonitor = siblings.some((n) => /\.sng$/i.test(n) || (listed !== undefined && n !== listed && !n.includes('.')));
  if (zoundMonitor) wanted.push(samplesDir);
  for (const sub of wanted) {
    const files = await list(`${base}/${sub}`);
    if (files.length > 0) subdirs[sub] = files;
  }
  const listing: CompanionListing = Object.keys(subdirs).length > 0 ? { siblings, subdirs } : { siblings };
  // Zound Monitor sets keep one Samples/ beside the authors' folders (Zound Monitor/Samples, songs in Zound Monitor/<author>/).
  if (zoundMonitor && !subdirs[samplesDir]) {
    const parent = base.replace(/\/[^/]+$/, '');
    if (parent !== base) {
      const files = await list(`${parent}/Samples`);
      if (files.length > 0) listing.parentSamples = files;
    }
  }
  return listing;
}

/** The sample half of a TFMX pair: smpl.<tune> or <tune>.smpl. */
export const isTfmxSampleFile = (name: string): boolean => /(^|\/)smpl\.[^/]*$|\.smpl$/i.test(name);

/**
 * Why a TFMX tune cannot open: its samples are in a second file that did not come with it. Null for any other file.
 * Only the headers of the two-file form count; TFMXPAK, TFHD and TFMX-MOD files hold their samples.
 */
export function missingTfmxSamplesNotice(moduleName: string, head: Uint8Array, companions: Iterable<string> = []): string | null {
  if (!/^(TFMX-SONG |TFMX |tfmxsong)/.test(String.fromCharCode(...head.subarray(0, 10)))) return null;
  const wanted = expectedCompanionNames(moduleName).find(isTfmxSampleFile);
  if (!wanted || [...companions].some(isTfmxSampleFile)) return null;
  return `${moduleName}: missing sample file ${wanted}. Open both files together.`;
}

/**
 * What a lone module's format is expected to want beside it — for the
 * prompt when a single file is dropped and nothing can be looked for.
 * Empty when the name carries no known role.
 */
export function expectedCompanionNames(moduleName: string, head?: Uint8Array): string[] {
  if (lower(moduleName).endsWith('.kdm')) return ['waves.kwv'];
  if (lower(moduleName).endsWith('.dtl')) return ['db.lib'];
  if (lower(moduleName).endsWith('.mdx')) {
    // shortcut: only a header whose name ends inside `head` (128 bytes from companionFetch) is seen; longer titles fetch nothing.
    const pdx = head ? mdxPdxNameFromHead(head) : '';
    return pdx ? [pdx] : [];
  }
  const { role } = splitName(moduleName);
  if (role === null) return [];
  // U4.5: a name alone never classifies a .sng. Only Richard Joseph's takes a
  // .ins; Zound Monitor keeps Samples/, GoatTracker needs nothing.
  if (role === 'sng' && !(head && isRichardJosephSong(head))) return [];
  const partners = EXPECTED_PARTNER[role];
  if (!partners) return [];
  const base = moduleName.split('/').pop() ?? moduleName;
  const roleFirst = lower(base).startsWith(role + '.');
  // Keep the tune's original casing for the prompt.
  const tune = roleFirst ? base.slice(role.length + 1) : base.slice(0, base.length - role.length - 1);
  const names = partners.map(p => {
    if (p === SHARED_BANK) return SHARED_BANK;
    if (p.startsWith('.')) return base + p;
    if (p === 'songplay') return 'songplay';
    if (p === 'patch.003') return base.slice(0, 3) + 'patch.003';
    return roleFirst ? `${p}.${tune}` : `${tune}.${p}`;
  });
  // Infogrames: the bank may be the set's shared one (bob4e.dum takes bob4.ins).
  if (role === 'dum' && !roleFirst) {
    const bank = infogramesBankStem(tune);
    if (bank) names.push(`${bank}.ins`);
  }
  return names;
}

/**
 * The files in a listing that are COMPANIONS of another listed module, as
 * paths relative to the directory (`smpl.jaguar`, `instruments/Saxophone.ss`).
 *
 * A song index must not offer these as songs: the jukebox listed SMUS
 * instrument files and the `.ins` half of an Infogrames pair, and each one
 * "failed to load" (ledger F11, F12). A file is a companion when some other
 * module in the listing resolves it - unless the two claim each other (the
 * `.dum`/`.ins` pair does) and `keepAsModule(file)` says this one is a song
 * in its own right; the caller answers that from the format registry.
 */
export function companionFilesIn(listing: CompanionListing, keepAsModule: (name: string) => boolean = () => false): Set<string> {
  const siblings = indexSiblings(listing.siblings);
  const claimedBy = new Map<string, Set<string>>();
  for (const module of listing.siblings) {
    const res = resolveIndexed(module, listing, siblings);
    for (const registered of res.companions) {
      // The file on disk is the read-from source when it differs (a shared `.ssd` as `<song>.SSD`).
      const c = res.sources[registered] ?? registered;
      if (lower(c) === lower(module)) continue;
      (claimedBy.get(c) ?? claimedBy.set(c, new Set()).get(c)!).add(module);
    }
  }
  const out = new Set<string>();
  for (const [file, claimants] of claimedBy) {
    const own = resolveIndexed(file, listing, siblings);
    const ownFiles = own.companions.map((c) => own.sources[c] ?? c);
    const mutual = siblings.names.has(file)
      && [...claimants].every((m) => ownFiles.includes(m));
    if (mutual && keepAsModule(file)) continue;
    out.add(file);
  }
  return out;
}


/**
 * Roles whose player cannot start without the partner file: UADE answers a
 * lone one with "file not found '/uade/SMP.<tune>'" / "'/uade/<tune>.ins'".
 * Only formats confirmed that way belong here; roles with a shared-bank
 * fallback or a single-file variant (TFMX `mdat`) stay out.
 */
export const PARTNER_REQUIRED_ROLES: ReadonlySet<string> = new Set(['jpn', 'jpnd', 'dum', 'kh']);

/**
 * Files in a listing that cannot play because the other half is not there:
 *
 *   * a module of a PARTNER_REQUIRED_ROLES role with nothing resolved beside
 *     it (`jpn.virocop-14` with no `smp.virocop-14`, `bob4e.dum` with no
 *     `bob4e.ins`, a Kris Hatlelid `.kh` with no `songplay` - UADE asks
 *     `/uade/songplay` again and again);
 *   * an AM bank - StarTrekker `<module>.nt` or Audio Sculpture
 *     `<module>.as` - whose `<module>` is not listed. The bank holds synth
 *     data only; offered alone UADE says "Cannot play file" / ret=-1.
 *
 * A song index must not offer these as songs (jukebox, 2026-10-06). The
 * partner is absent from the corpus, so no loader can supply it.
 */
export function partnerlessFilesIn(listing: CompanionListing): Set<string> {
  const out = new Set<string>();
  const siblings = indexSiblings(listing.siblings);
  let claimed: Set<string> | undefined;
  for (const file of listing.siblings) {
    const { role } = splitName(file);
    if (role !== null && PARTNER_REQUIRED_ROLES.has(role)
      && resolveIndexed(file, listing, siblings).companions.length === 0) out.add(file);
    // A lone instrument bank (Richard Joseph `<tune>.ins`, Infogrames `<set>.ins`) no listed song claims:
    // richard-joseph/bob4.ins offered alone is UADE "Cannot play file" / ret=-1.
    if (role === 'ins' && !(claimed ??= companionFilesIn(listing)).has(file)) out.add(file);
    const owner = /^(.+)\.(nt|as)$/i.exec(file);
    if (owner && !siblings.find(lower(owner[1]))) out.add(file);
  }
  return out;
}

/**
 * Files in one directory listing that are not songs: companions another
 * listed module claims plus halves whose partner is missing. Lower case.
 * The song index and the demo file browser both hide these (2026-12-10:
 * the browser offered `smp.*`, `.ins` and Sonix instruments as songs).
 */
export function nonSongFilesIn(listing: CompanionListing, keepAsModule: (name: string) => boolean = () => false): Set<string> {
  return new Set([...companionFilesIn(listing, keepAsModule), ...partnerlessFilesIn(listing)].map(lower));
}
