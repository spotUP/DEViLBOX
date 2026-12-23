/**
 * companionFetch - read a module's partner files for the browser, one way for
 * every in-app load path (file browser, jukebox).
 *
 * The resolver (companionResolver.ts) decides WHICH files from a directory
 * listing. This module supplies that listing and reads the files. Both loaders
 * used to list a directory their own way: the file browser read the bundled
 * file manifest, which only holds the common module and audio extensions, so
 * in a mixed folder such as a songs/<format> dir it never saw WantedTeam.bin, a
 * `.nt`, a `.ssd` or a `smpl.*` partner. The jukebox read the song index and
 * found them. The same song then loaded with partners from one and without
 * them from the other (2026-10-05).
 *
 * The listing comes from the song index (built from the disk by
 * scripts/build-song-index.ts, every file of every song directory), then from
 * the server API for paths the index does not cover.
 */
import { expectedCompanionNames, resolveCompanions, type CompanionListing } from './companionResolver';
import { sunTronicCompanionPaths } from './formats/SunTronicV13';
import { detectFormatFromContent } from './FormatRegistry';
import { smusInstrumentNames } from './formats/IffSmusDetect';
import { zoundMonitorUsesSample } from './formats/ZoundMonitorParser';
import { listServerDirectory, readServerFile, readStaticFile } from '@/lib/serverFS';

/** Where a load path lists directories and reads files. Paths are relative to public/data, e.g. `songs/<format>/`. */
export interface CompanionIO {
  listing(dir: string): Promise<CompanionListing | null>;
  read(path: string): Promise<ArrayBuffer | null>;
  /** The directory as the server holds it now, asked when `listing` (the song index) lacks a partner the format names. */
  freshListing?(dir: string): Promise<CompanionListing | null>;
}

/**
 * The directory a song file sits in: its OWN directory, not the directory its
 * index row is named for. A row such as `iff-smus/- unknown` holds songs in
 * subfolders (`42/42.smus` beside `42/instruments/`); resolving companions
 * against the row's directory found no Instruments and every Sonix row failed
 * silent in the jukebox (2026-10-06).
 */
export function directoryOfFile(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash >= 0 ? path.slice(0, slash + 1) : '';
}

/** Ensure a directory path is relative to public/data and ends with `/`. */
function normaliseDir(dir: string): string {
  const d = dir.replace(/^\/+/, '').replace(/^data\//, '');
  return d.endsWith('/') ? d : `${d}/`;
}

/** The format must have partners beside it: a named partner, or Zound Monitor's Samples/ (by content, U4.5). */
function expectsCompanions(filename: string, moduleBytes: ArrayBuffer | undefined): boolean {
  const head = moduleBytes ? new Uint8Array(moduleBytes, 0, Math.min(128, moduleBytes.byteLength)) : undefined;
  if (expectedCompanionNames(filename, head).length > 0) return true;
  return /\.minigsf$/i.test(filename) || (!!moduleBytes && isZoundMonitorContent(filename, moduleBytes));
}

function isZoundMonitorContent(filename: string, moduleBytes: ArrayBuffer): boolean {
  // Whole file: the structure check of an extensionless song reads past the header.
  return detectFormatFromContent(filename, new Uint8Array(moduleBytes))?.key === 'zoundMonitor';
}

/**
 * The partner files of `filename`, which lives in `dir`, keyed by the name the
 * replayer opens. `moduleBytes` lets a format name its own sidecars (SunTronic
 * V1.3 names each instr/ sample inside the module).
 */
export async function gatherCompanions(
  filename: string,
  dir: string,
  moduleBytes: ArrayBuffer | undefined,
  io: CompanionIO = appCompanionIO,
): Promise<Map<string, ArrayBuffer>> {
  const base = normaliseDir(dir);
  const companions = new Map<string, ArrayBuffer>();

  // SunTronic V1.3 opens instr/<name>.x through dos.library; the module holds
  // the exact names, which beat any listing rule.
  if (moduleBytes) {
    for (const rel of sunTronicCompanionPaths(moduleBytes)) {
      const buf = await io.read(base + rel);
      if (buf) companions.set(rel, buf);
    }
    if (companions.size > 0) return companions;
  }

  let listing = await io.listing(base);
  const head = moduleBytes ? new Uint8Array(moduleBytes, 0, Math.min(128, moduleBytes.byteLength)) : undefined;
  let resolved = listing ? resolveCompanions(filename, listing, head) : null;
  // A song index older than the folder (cached by the browser, or built before a
  // partner was added: ken-silverman-kdm listed without waves.kwv until 2026-11-28)
  // hides a partner the format must have; the server's listing is the truth then.
  if ((!resolved || resolved.companions.length === 0) && io.freshListing && expectsCompanions(filename, moduleBytes)) {
    const fresh = await io.freshListing(base);
    if (fresh) { listing = fresh; resolved = resolveCompanions(filename, fresh, head); }
  }
  if (!listing || !resolved) return companions;
  // Zound Monitor: the Samples/ folder serves every song in the set; read only the files this song's sample table names.
  const song = moduleBytes && isZoundMonitorContent(filename, moduleBytes) ? new Uint8Array(moduleBytes) : null;
  for (const key of resolved.companions) {
    if (song && !zoundMonitorUsesSample(song, key)) continue;
    const buf = await io.read(base + (resolved.sources[key] ?? key));
    if (buf) companions.set(key, buf);
  }
  // Modland's Sonix songs (scores/<author>/<song>.smus, tiny/<game>/<song>.tiny) share one instruments/ folder at the root
  // of the set, lower-case names. It holds 800 files, so read the ones the song names; a sampled one keeps its waveform in a .ss beside it.
  if (companions.size === 0 && moduleBytes) {
    const root = base.replace(/(?:[^/]+\/){2}$/, '');
    const bytes = new Uint8Array(moduleBytes);
    const names = /\.tiny$|^tiny\./i.test(filename)
      ? (await import('./formats/SonixMusicDriverParser')).sonixTinyInstrumentFiles(bytes)
      : smusInstrumentNames(bytes);
    for (const name of names) {
      const file = `instruments/${name.toLowerCase()}`;
      const instr = await io.read(`${root}${file}.instr`);
      if (!instr) continue;
      companions.set(`${file}.instr`, instr);
      const sampled = new TextDecoder('latin1').decode(new Uint8Array(instr, 0, Math.min(12, instr.byteLength))) === 'SampledSound';
      const wave = sampled ? await io.read(`${root}${file}.ss`) : null;
      if (wave) companions.set(`${file}.ss`, wave);
    }
  }
  return companions;
}

interface SongIndexListings {
  dirs: Record<string, CompanionListing>;
}

let songIndex: Promise<SongIndexListings | null> | null = null;

/** The song index's directory listings, fetched once. */
function songIndexListings(): Promise<SongIndexListings | null> {
  songIndex ??= (async () => {
    try {
      const base = import.meta.env.BASE_URL || '/';
      // 'no-cache': revalidate, so the browser's heuristic cache never hands back an index older than the folders.
      const res = await fetch(`${base}data/songs/index.json`, { cache: 'no-cache' });
      if (!res.ok) return null;
      const json = (await res.json()) as Partial<SongIndexListings>;
      return json.dirs ? { dirs: json.dirs } : null;
    } catch {
      return null;
    }
  })();
  return songIndex;
}

/**
 * The bundled song directory (relative to public/data, e.g. `songs/behringer-td-3/`)
 * whose song index listing holds `filename`, matched case-insensitively; null when none does.
 * For a file dropped from disk: the browser knows its name, never its folder.
 */
export async function bundledSongDir(filename: string): Promise<string | null> {
  const index = await songIndexListings();
  const want = filename.toLowerCase();
  for (const [dir, listing] of Object.entries(index?.dirs ?? {})) {
    if (listing.siblings.some((n) => n.toLowerCase() === want)) return `${dir.replace(/^\/data\//, '')}/`;
  }
  return null;
}

/** Test seam: forget the cached index. */
export function resetCompanionIndexCache(): void {
  songIndex = null;
}

/** A directory listed by the server API, in the resolver's shape. */
async function serverListing(dir: string): Promise<CompanionListing | null> {
  const list = async (path: string) => {
    try { return await listServerDirectory(path); } catch { return []; }
  };
  const entries = await list(dir);
  if (entries.length === 0) return null;
  const listing: CompanionListing = { siblings: entries.filter((e) => !e.isDirectory).map((e) => e.name) };
  const subdirs: Record<string, string[]> = {};
  for (const e of entries) {
    if (!e.isDirectory) continue;
    subdirs[e.name] = (await list(`${dir}${e.name}/`)).filter((f) => !f.isDirectory).map((f) => f.name);
  }
  if (Object.keys(subdirs).length) listing.subdirs = subdirs;
  // List the parent before reading its Samples/: a blind request 404s for every
  // song whose parent has none (every EdLib .d00, 2026-11-24).
  const parent = dir.replace(/[^/]+\/$/, '');
  const parentDirs = (await list(parent)).filter((e) => e.isDirectory).map((e) => e.name);
  const samplesDir = parentDirs.find((n) => n.toLowerCase() === 'samples');
  if (samplesDir) {
    const parentSamples = (await list(`${parent}${samplesDir}/`)).filter((f) => !f.isDirectory).map((f) => f.name);
    if (parentSamples.length) listing.parentSamples = parentSamples;
    if (samplesDir !== 'Samples') listing.parentSamplesDir = samplesDir;
  }
  // Appetizer: songs in lieder/, their 8SVX instruments in instrumente/ beside it.
  const instrDir = parentDirs.find((n) => n.toLowerCase() === 'instrumente');
  if (instrDir) {
    const files = (await list(`${parent}${instrDir}/`)).filter((f) => !f.isDirectory).map((f) => f.name);
    if (files.length) listing.parentInstruments = { dir: instrDir, files };
  }
  return listing;
}

/** The in-app IO: song index then server for listings; static bundle then server for reads. */
export const appCompanionIO: CompanionIO = {
  async listing(dir) {
    const index = await songIndexListings();
    const fromIndex = index?.dirs[`/data/${dir.replace(/\/$/, '')}`];
    return fromIndex ?? serverListing(dir);
  },
  freshListing: serverListing,
  async read(path) {
    try { return await readStaticFile(path); } catch { /* not in the static bundle */ }
    try { return await readServerFile(path); } catch { /* not on the server */ }
    return null;
  },
};
