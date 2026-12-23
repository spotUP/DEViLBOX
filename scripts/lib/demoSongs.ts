/**
 * Which files under public/data/songs are songs. The one selection the jukebox index (build-song-index.ts) and the
 * file dialog's manifest (generate-file-manifest.js) share, built on the app's own format detection.
 */
import { existsSync, readdirSync, readFileSync, statSync, openSync, readSync, closeSync } from 'node:fs';
import { join, relative, basename, dirname, extname, sep } from 'node:path';
import { detectFormat, detectFormatFromContent, isSongByName, isSupportedByHeader } from '../../src/lib/import/FormatRegistry';
import { MAX_SUBDIR_FILES, isDocumentFile, isInSampleDirectory, isNonSongAsset, isWorkbenchToolIcon, nonSongFilesIn } from '../../src/lib/import/companionResolver';

const ROOT = process.cwd();
export const SONGS_ROOT = join(ROOT, 'public/data/songs');

const SKIP_DIR = new Set(['.git', 'node_modules']);

/** Folder contents, read once: the walk, the companion listings and the parent listings all need the same folders. */
const namesByDir = new Map<string, string[]>();
function namesIn(dir: string): string[] {
  let names = namesByDir.get(dir);
  if (!names) namesByDir.set(dir, names = readdirSync(dir));
  return names;
}

/**
 * A directory listing, in the shape `resolveCompanions()` expects.
 *
 * The jukebox must load a song the way DEViLBOX loads it, companions and all
 * — a TFMX tune without its `smpl.` partner, or a Sonix song without its
 * `.ss`/`.instr`, is not a test of anything. The resolution logic already
 * exists and is pure (`src/lib/import/companionResolver.ts`); what it needs
 * is a listing, so the index carries one per directory.
 */
export interface DirListing {
  siblings: string[];
  subdirs?: Record<string, string[]>;
  parentSamples?: string[];
  parentSamplesDir?: string;
  parentInstruments?: { dir: string; files: string[] };
}

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const name of namesIn(d)) {
      if (SKIP_DIR.has(name) || name.startsWith('.')) continue;
      const full = join(d, name);
      if (statSync(full).isDirectory()) { walk(full); continue; }
      if (isDocumentFile(name)) continue;
      out.push(full);
    }
  };
  walk(dir);
  return out.sort();
}

export const webPath = (f: string) => `/${relative(join(ROOT, 'public'), f)}`;

/** Directories directly under a format directory — Furnace's chips, and any
 *  other format that organises its corpus by machine. */
function subdirsOf(dir: string): string[] {
  return namesIn(dir)
    .filter((n) => !n.startsWith('.') && !SKIP_DIR.has(n))
    .filter((n) => statSync(join(dir, n)).isDirectory())
    .sort();
}

/** Listings by directory (relative to public/), shared by every row from it. */
export const dirs: Record<string, DirListing> = {};

/** Cap: a listing exists to find a handful of companions, not to mirror a
 *  directory of thousands into the browser. Matches MAX_SUBDIR_FILES. */
const MAX_LISTED = MAX_SUBDIR_FILES;

export function listingFor(dir: string): string {
  const key = `/${relative(join(ROOT, 'public'), dir)}`;
  if (dirs[key]) return key;
  const names = namesIn(dir).filter((n) => !n.startsWith('.'));
  const siblings: string[] = [];
  const subdirs: Record<string, string[]> = {};
  for (const n of names) {
    if (statSync(join(dir, n)).isDirectory()) {
      subdirs[n] = namesIn(join(dir, n)).filter((x) => !x.startsWith('.')).slice(0, MAX_LISTED);
    } else {
      siblings.push(n);
    }
  }
  // ZoundMonitor keeps `Samples/` beside the song's DIRECTORY, one level up.
  let parentSamples: string[] | undefined;
  let parentSamplesDir: string | undefined;
  try {
    const name = namesIn(join(dir, '..')).find((n) => n.toLowerCase() === 'samples');
    const up = name ? join(dir, '..', name) : '';
    if (name && statSync(up).isDirectory()) {
      parentSamples = namesIn(up).filter((n) => !n.startsWith('.')).slice(0, MAX_LISTED);
      if (name !== 'Samples') parentSamplesDir = name;
    }
  } catch { /* no Samples directory beside it */ }
  // Appetizer keeps 8SVX instruments in `instrumente/` beside the songs' `lieder/`.
  let parentInstruments: { dir: string; files: string[] } | undefined;
  try {
    const up = join(dir, '..', 'instrumente');
    if (statSync(up).isDirectory()) {
      const files = namesIn(up).filter((n) => !n.startsWith('.') && statSync(join(up, n)).isFile()).slice(0, MAX_LISTED);
      if (files.length) parentInstruments = { dir: 'instrumente', files };
    }
  } catch { /* no instrumente directory beside it */ }

  dirs[key] = {
    siblings: siblings.slice(0, MAX_LISTED),
    ...(Object.keys(subdirs).length ? { subdirs } : {}),
    ...(parentSamples ? { parentSamples } : {}),
    ...(parentSamplesDir ? { parentSamplesDir } : {}),
    ...(parentInstruments ? { parentInstruments } : {}),
  };
  return key;
}

/** The first bytes of a file, for the content-aware detection (never the whole corpus in memory). */
function headOf(path: string, n = 128): Uint8Array {
  const fd = openSync(path, 'r');
  try {
    const buf = Buffer.alloc(n);
    const got = readSync(fd, buf, 0, n, 0);
    return new Uint8Array(buf.buffer, buf.byteOffset, got);
  } finally { closeSync(fd); }
}

/**
 * Drop the files that belong WITH a song in `dir`: the `instruments/*.ss` a
 * SMUS owns, the `.ins` of an Infogrames `.dum`. Listed as songs they each
 * "failed to load" and were judged broken formats (ledger F11, F12). The
 * rule is the resolver's own, run backwards (`companionFilesIn`).
 */
const companionsByDir = new Map<string, Set<string>>();
function companionsIn(dir: string): Set<string> {
  let set = companionsByDir.get(dir);
  if (!set) {
    const listing = dirs[listingFor(dir)];
    set = nonSongFilesIn(listing, isSongByName);
    companionsByDir.set(dir, set);
  }
  return set;
}
/** A module claims companions beside it (`smpl.x`) or one directory down
 *  (`instruments/Saxophone.ss`), so a file is checked against the listing of
 *  its own directory and of its parent. */
function isCompanionFile(f: string): boolean {
  const own = dirname(f);
  if (companionsIn(own).has(basename(f).toLowerCase())) return true;
  const up = dirname(own);
  return up !== own && companionsIn(up).has(relative(up, f).toLowerCase());
}
function withoutCompanions(files: string[]): string[] {
  return files.filter((f) => !isInSampleDirectory(relative(SONGS_ROOT, f)) && !isNonSongAsset(relative(SONGS_ROOT, f).split(sep).join('/')) && !isCompanionFile(f)
    && !(existsSync(`${f}.info`) && isWorkbenchToolIcon(headOf(`${f}.info`, 0x31))));
}

/** No NUL and at least 90% printable (Latin-1 or tab/CR/LF): a readme or source file, never song data. Word-processor
 *  notes carry a few control bytes (appetizer/lieder/Bitte Lesen ! = Appetizer:Write, 0x03/0x06). */
function isTextNote(head: Uint8Array): boolean {
  if (head.includes(0)) return false;
  const printable = head.filter((b) => (b >= 0x20 && b !== 0x7f) || b === 0x09 || b === 0x0a || b === 0x0d).length;
  return printable >= head.length * 0.9;
}

/** First bytes that mark a program, archive, cartridge, picture, recording or instrument bank. */
/* eslint-disable no-control-regex -- file signatures hold control bytes */
const NON_SONG_MAGIC: readonly RegExp[] = [
  /^MZ/, /^\0\0\x03\xf3/, /^[\xce\xcf]\xfa\xed\xfe/, /^\xca\xfe\xba\xbe/, /^Microsoft C\/C\+\+/, // DOS/Windows, Amiga, Mac programs, debug database
  /^PK\x03\x04/, /^\x8bBACKUP/, /^Rar!/, /^7z\xbc\xaf/, /^\x1f\x8b/, /^..-lh\w-/s, /^ITSF/, // archives, Windows help
  /^NES\x1a/, /^FDS\x1a/, // NES cartridge and disk images
  /^GIF8/, /^BM.{4}\0{4}/s, /^\0\0\x01\0/, /^FORM.{4}ILBM/s, // pictures
  /^OggS/, /^RIFF.{4}(AVI |WAVE)/s, // recordings
  /^..ADLIB-/s, /^FTI/, // AdLib and FamiTracker instruments
];
/* eslint-enable no-control-regex */
/**
 * Files whose bytes carry no mark, so only their place tells them: the AdLib instrument bank beside Ken's songs, Sonix's
 * own program parts, the data files of the NSF tools, two drum samples in the Technocop source, a sequencer's converter
 * and the shared program of a GSF set.
 */
const NON_SONG_PATH = /^(ad-lib\/ken's adlib music\/.*\/insts\.dat|sonix\/miscellaneous\/.*\.(tech|kybd|code)|nsf\/(chiptune tools|nsf players)\/.*\.(bin|dat|tmp)|nsf\/music source code\/.*\.s77|nsf\/chiptune artists\/.*\.(rsc|prg)|nsf\/.*\.gsflib)$/i;

/** For a file no format claims only: archives and Amiga programs are real songs in the formats that use them. */
export function holdsNoSong(path: string): boolean {
  const head = headOf(path);
  const text = Buffer.from(head).toString('latin1');
  return NON_SONG_MAGIC.some((m) => m.test(text)) || isTextNote(head)
    || NON_SONG_PATH.test(relative(SONGS_ROOT, path).split(sep).join('/'));
}

export interface SongGroup {
  /** Folder name, or `folder / machine` when the folder holds one subfolder per machine. */
  label: string;
  dir: string;
  subformat?: string;
  files: SongFile[];
}
export interface SongFile {
  path: string;
  /** The format's own extension names it, so it opens whatever its bytes refine the format to. */
  namedByExtension: boolean;
  /** Null when the registry cannot name the file. Reads the file's head on first use. */
  readonly formatKey: string | null;
}

const namedByExtension = (name: string): boolean => !!detectFormat(name)?.extRegex?.test(name);

/** The folders directly under public/data/songs. */
export const songFolders = (): string[] => subdirsOf(SONGS_ROOT);

/** Every song in `folders`, grouped by the folder (and machine) it belongs to. */
export function songGroups(folders: readonly string[] = songFolders()): SongGroup[] {
  const groups: SongGroup[] = [];
  const addGroup = (label: string, dir: string, allFiles: string[], subformat?: string): void => {
    const files: SongGroup['files'] = [];
    for (const path of withoutCompanions(allFiles)) {
      const name = basename(path).toLowerCase();
      // An empty file (nsf/.../NSFDialogModel.h) holds no song.
      if (statSync(path).size === 0) continue;
      // Opening 30k files takes most of the run, so only a file its extension does not name is read here.
      const byExtension = namedByExtension(name);
      let det: ReturnType<typeof detectFormatFromContent> | undefined;
      if (!byExtension) {
        // Speedy A1 System is told from Sonic Arranger by a table behind the patterns, so a .sas is read whole.
        const head = headOf(path, name.endsWith('.sas') ? statSync(path).size : undefined);
        det = detectFormatFromContent(name, head);
        // Plain text that no format claims (appetizer/lieder/Bitte Lesen !), or claimed only by a name prefix
        // (nsf/.../nsf.cpp), is a note or source file. A format's own extension keeps text-headed songs (RAD, EdLib).
        if (isTextNote(head) && !det?.extRegex?.test(name)) continue;
      }
      files.push({
        path,
        namedByExtension: byExtension,
        get formatKey() {
          if (det === undefined) det = detectFormatFromContent(name, headOf(path));
          return det?.key ?? null;
        },
      });
    }
    if (files.length) groups.push({ label, dir, ...(subformat ? { subformat } : {}), files });
  };

  for (const dirName of folders) {
    const dir = join(SONGS_ROOT, dirName);
    const subs = subdirsOf(dir);
    if (subs.length === 0) {
      addGroup(dirName, dir, filesUnder(dir));
      continue;
    }

    const loose = namesIn(dir)
      .filter((n) => !n.startsWith('.') && !statSync(join(dir, n)).isDirectory())
      .filter((n) => !isDocumentFile(n))
      .sort()
      .map((n) => join(dir, n));

    // One subfolder holding everything is not a machine split: keep the top
    // folder's name as the row id so existing links (e.g. 'dirk-bialluch') hold.
    // A loose copy of a file the subfolder also holds (dirk-bialluch's stray
    // tpu.timelock ingame, missing its smp. companion) does not count.
    const strays = subs.length === 1 ? new Set(namesIn(join(dir, subs[0]))) : new Set<string>();
    if (subs.length === 1 && withoutCompanions(loose).every((f) => strays.has(basename(f)))) {
      addGroup(dirName, join(dir, subs[0]), filesUnder(join(dir, subs[0])));
      continue;
    }

    // A directory of directories: one group per machine, plus whatever sits
    // loose alongside them.
    for (const sub of subs) {
      addGroup(`${dirName} / ${sub}`, join(dir, sub), filesUnder(join(dir, sub)), sub);
    }
    addGroup(dirName, dir, loose);
  }
  return groups;
}

/**
 * Whether the app opens `file`: its format is known, or the loader recognises it from the whole file (SunTronic and
 * BugMon songs have no name marker), or it is a type the app opens outside the registry (`otherExtensions`).
 */
export function isOpenable(file: SongFile, otherExtensions: ReadonlySet<string>): boolean {
  if (file.namedByExtension || file.formatKey || otherExtensions.has(extname(file.path).toLowerCase())) return true;
  const name = basename(file.path);
  const bytes = new Uint8Array(readFileSync(file.path));
  return detectFormatFromContent(name.toLowerCase(), bytes) !== null || isSupportedByHeader(bytes, name);
}
