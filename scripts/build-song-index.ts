/**
 * Build the jukebox's song index: one playable song for every format
 * DEViLBOX claims to support, plus every Furnace subformat.
 *
 * The corpus holds ~15k files in 186 directories, but the directory names are
 * not the authority on what the app can play — `FORMAT_REGISTRY` is, with 206
 * entries. So this matches real corpus files against the registry using
 * `detectFormat()`, the SAME function the loader uses. Anything the registry
 * knows and the corpus cannot demonstrate comes out as a coverage GAP rather
 * than silently not existing, which is the question an audit actually asks.
 *
 * Furnace is one registry entry but many machines, so its songs are split by
 * the chip directory they sit in (`furnace/gameboy`, `furnace/nes`, …). The
 * same is done for any format whose corpus directory has subdirectories: a
 * subformat that plays differently deserves its own row.
 *
 * Regenerate after adding songs:
 *     npx tsx --tsconfig tsconfig.app.json scripts/build-song-index.ts
 */
import { existsSync, readdirSync, statSync, writeFileSync, openSync, readSync, closeSync } from 'node:fs';
import { join, relative, basename, dirname, sep } from 'node:path';
import { FORMAT_REGISTRY, detectFormatFromContent, isSongByName } from '../src/lib/import/FormatRegistry';
import { MAX_SUBDIR_FILES, isInSampleDirectory, isNonSongAsset, isWorkbenchToolIcon, nonSongFilesIn } from '../src/lib/import/companionResolver';

const ROOT = process.cwd();
const SONGS_ROOT = join(ROOT, 'public/data/songs');
const OUT = join(SONGS_ROOT, 'index.json');
/** Every playable corpus file, for the jukebox's file-name search. */
const FILES_OUT = join(SONGS_ROOT, 'files.json');

/** Enough takes to move on when the first file of a format is a bad example —
 *  which happened twice in one night — without shipping 15k names. */
const PER_ENTRY = 6;

// `.instr` is a Sonix instrument; no registry entry plays one as a song.
const SKIP_EXT = new Set(['.json', '.md', '.txt', '.png', '.jpg', '.jpeg', '.webp', '.html', '.instr', '.bak', '.info']);
const SKIP_DIR = new Set(['.git', 'node_modules']);

/**
 * A directory listing, in the shape `resolveCompanions()` expects.
 *
 * The jukebox must load a song the way DEViLBOX loads it, companions and all
 * — a TFMX tune without its `smpl.` partner, or a Sonix song without its
 * `.ss`/`.instr`, is not a test of anything. The resolution logic already
 * exists and is pure (`src/lib/import/companionResolver.ts`); what it needs
 * is a listing, so the index carries one per directory.
 */
interface DirListing {
  siblings: string[];
  subdirs?: Record<string, string[]>;
  parentSamples?: string[];
  parentSamplesDir?: string;
  parentInstruments?: { dir: string; files: string[] };
}

interface Entry {
  /** Stable id, also the key a fault report writes to on the :4444 tracker. */
  id: string;
  /** What the list shows. */
  label: string;
  /** Registry key, or null when the corpus has a song the registry cannot name. */
  formatKey: string | null;
  /** Machine / chip, for formats that have several. */
  subformat?: string;
  files: string[];
  total: number;
  /** Key into `dirs` — where this row's songs live, and what sits beside them. */
  dir: string;
}

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      if (SKIP_DIR.has(name) || name.startsWith('.')) continue;
      const full = join(d, name);
      if (statSync(full).isDirectory()) { walk(full); continue; }
      const dot = name.lastIndexOf('.');
      if (dot > 0 && SKIP_EXT.has(name.slice(dot).toLowerCase())) continue;
      out.push(full);
    }
  };
  walk(dir);
  return out.sort();
}

const webPath = (f: string) => `/${relative(join(ROOT, 'public'), f)}`;

/** Directories directly under a format directory — Furnace's chips, and any
 *  other format that organises its corpus by machine. */
function subdirsOf(dir: string): string[] {
  return readdirSync(dir)
    .filter((n) => !n.startsWith('.') && !SKIP_DIR.has(n))
    .filter((n) => statSync(join(dir, n)).isDirectory())
    .sort();
}

const entries: Entry[] = [];
/** Registry keys the corpus can actually demonstrate. */
const covered = new Set<string>();

/**
 * One row per FORMAT, not per directory.
 *
 * Most directories hold a single format and become one row. Two shapes break
 * that and both are real:
 *
 *  - a few directories still mix formats (misc, unsorted leftovers). Grouped by
 *    directory they would collapse into one useless row.
 *  - `furnace/` is one format on many machines, each of which plays through
 *    different chip code and breaks independently.
 *
 * So files are grouped by (directory, detected format), using the app's own
 * `detectFormat()`. A directory whose files all detect the same way still
 * produces exactly one row, which is the common case.
 */
/** Listings by directory (relative to public/), shared by every row from it. */
const dirs: Record<string, DirListing> = {};

/** Cap: a listing exists to find a handful of companions, not to mirror a
 *  directory of thousands into the browser. Matches MAX_SUBDIR_FILES. */
const MAX_LISTED = MAX_SUBDIR_FILES;

function listingFor(dir: string): string {
  const key = `/${relative(join(ROOT, 'public'), dir)}`;
  if (dirs[key]) return key;
  const names = readdirSync(dir).filter((n) => !n.startsWith('.'));
  const siblings: string[] = [];
  const subdirs: Record<string, string[]> = {};
  for (const n of names) {
    if (statSync(join(dir, n)).isDirectory()) {
      subdirs[n] = readdirSync(join(dir, n)).filter((x) => !x.startsWith('.')).slice(0, MAX_LISTED);
    } else {
      siblings.push(n);
    }
  }
  // ZoundMonitor keeps `Samples/` beside the song's DIRECTORY, one level up.
  let parentSamples: string[] | undefined;
  let parentSamplesDir: string | undefined;
  try {
    const name = readdirSync(join(dir, '..')).find((n) => n.toLowerCase() === 'samples');
    const up = name ? join(dir, '..', name) : '';
    if (name && statSync(up).isDirectory()) {
      parentSamples = readdirSync(up).filter((n) => !n.startsWith('.')).slice(0, MAX_LISTED);
      if (name !== 'Samples') parentSamplesDir = name;
    }
  } catch { /* no Samples directory beside it */ }
  // Appetizer keeps 8SVX instruments in `instrumente/` beside the songs' `lieder/`.
  let parentInstruments: { dir: string; files: string[] } | undefined;
  try {
    const up = join(dir, '..', 'instrumente');
    if (statSync(up).isDirectory()) {
      const files = readdirSync(up).filter((n) => !n.startsWith('.') && statSync(join(up, n)).isFile()).slice(0, MAX_LISTED);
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
function withoutCompanions(_dir: string, files: string[]): string[] {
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

/** Every song file with the format (and chip) it detected as, so a file can be
 *  found by name and reported against its format's row. */
const allSongFiles: Array<{ path: string; formatKey: string | null; subformat?: string }> = [];

function addRows(dirLabel: string, dir: string, allFiles: string[], subformat?: string): void {
  const files = withoutCompanions(dir, allFiles);
  if (files.length === 0) return;
  const byFormat = new Map<string | null, string[]>();
  for (const f of files) {
    const head = headOf(f);
    const det = detectFormatFromContent(basename(f).toLowerCase(), head);
    const key = det?.key ?? null;
    // Plain text that no format claims (appetizer/lieder/Bitte Lesen !), or claimed only by a name prefix
    // (nsf/.../nsf.cpp), is a note or source file. A format's own extension keeps text-headed songs (RAD, EdLib).
    // An empty file (nsf/.../NSFDialogModel.h) holds no song either.
    if (head.length === 0 || (isTextNote(head) && !det?.extRegex?.test(basename(f).toLowerCase()))) continue;
    const list = byFormat.get(key);
    if (list) list.push(f); else byFormat.set(key, [f]);
    allSongFiles.push({ path: webPath(f), formatKey: key, ...(subformat ? { subformat } : {}) });
  }

  const several = byFormat.size > 1;
  for (const [formatKey, group] of byFormat) {
    if (formatKey) covered.add(formatKey);
    const def = formatKey ? FORMAT_REGISTRY.find((f) => f.key === formatKey) : undefined;
    // Only name the format in the label when the directory holds more than
    // one — otherwise every row would read "ahx / AHX".
    const label = several && def ? `${dirLabel} / ${def.label}` : dirLabel;
    entries.push({
      id: [dirLabel.replace(/\s*\/\s*/g, '-'), several ? formatKey ?? 'unknown' : null]
        .filter(Boolean).join('-'),
      label,
      formatKey,
      ...(subformat ? { subformat } : {}),
      files: group.slice(0, PER_ENTRY).map(webPath),
      total: group.length,
      dir: listingFor(dir),
    });
  }
}

for (const dirName of readdirSync(SONGS_ROOT).sort()) {
  if (SKIP_DIR.has(dirName) || dirName.startsWith('.')) continue;
  const dir = join(SONGS_ROOT, dirName);
  if (!statSync(dir).isDirectory()) continue;

  const subs = subdirsOf(dir);
  if (subs.length === 0) {
    addRows(dirName, dir, filesUnder(dir));
    continue;
  }

  const loose = readdirSync(dir)
    .filter((n) => !n.startsWith('.') && !statSync(join(dir, n)).isDirectory())
    .filter((n) => { const d = n.lastIndexOf('.'); return !(d > 0 && SKIP_EXT.has(n.slice(d).toLowerCase())); })
    .sort()
    .map((n) => join(dir, n));

  // One subfolder holding everything is not a machine split: keep the top
  // folder's name as the row id so existing links (e.g. 'dirk-bialluch') hold.
  // A loose copy of a file the subfolder also holds (dirk-bialluch's stray
  // tpu.timelock ingame, missing its smp. companion) does not count.
  const strays = subs.length === 1 ? new Set(readdirSync(join(dir, subs[0]))) : new Set<string>();
  if (subs.length === 1 && withoutCompanions(dir, loose).every((f) => strays.has(basename(f)))) {
    addRows(dirName, join(dir, subs[0]), filesUnder(join(dir, subs[0])));
    continue;
  }

  // A directory of directories: one group per machine, plus whatever sits
  // loose alongside them.
  for (const sub of subs) {
    addRows(`${dirName} / ${sub}`, join(dir, sub), filesUnder(join(dir, sub)), sub);
  }
  addRows(dirName, dir, loose);
}

/** Registry formats with nothing in the corpus to prove them. */
const gaps = FORMAT_REGISTRY
  .filter((f) => !covered.has(f.key))
  .map((f) => ({ formatKey: f.key, label: f.label }))
  .sort((a, b) => a.label.localeCompare(b.label));

/**
 * One row per format (owner, 2026-10-06: "we only need one song per format").
 * Directories of directories made a row per artist folder - DefleMask had 176
 * rows, SNDH 82. Rows of one format collapse to the one with the most takes;
 * its takes stay in its own directory so companions still resolve. Furnace
 * keeps a row per chip: each chip is a different sound engine. Rows whose
 * format was not detected are kept as they are.
 */
function onePerFormat(rows: Entry[]): Entry[] {
  const best = new Map<string, Entry>();
  const kept: Entry[] = [];
  for (const row of rows) {
    if (!row.formatKey) { kept.push(row); continue; }
    const perChip = row.dir.startsWith('/data/songs/furnace/') && row.subformat;
    const key = perChip ? `${row.formatKey}/${row.subformat}` : row.formatKey;
    const prev = best.get(key);
    if (!prev || row.total > prev.total) best.set(key, row);
  }
  return [...kept, ...best.values()];
}

const deduped = onePerFormat(entries);
entries.length = 0;
entries.push(...deduped);
entries.sort((a, b) => a.label.localeCompare(b.label));

writeFileSync(OUT, `${JSON.stringify({
  generated: new Date().toISOString(),
  perEntry: PER_ENTRY,
  registryTotal: FORMAT_REGISTRY.length,
  covered: covered.size,
  entries,
  dirs,
  gaps,
}, null, 2)}\n`);

console.log(
  `[song-index] ${entries.length} rows (${covered.size}/${FORMAT_REGISTRY.length} registry formats covered, `
  + `${gaps.length} with no test song) → ${relative(ROOT, OUT)}`,
);

/**
 * The file index: [web path, row id] for every song file, the row id being the
 * one-per-format row the file belongs to (Furnace: per chip), or null when the
 * registry cannot name the file. Not folded into index.json: the jukebox loads
 * that at once, and this one only when somebody types a file name.
 */
const rowIdFor = new Map<string, string>();
for (const e of entries) {
  if (!e.formatKey) continue;
  const perChip = e.dir.startsWith('/data/songs/furnace/') && e.subformat;
  rowIdFor.set(perChip ? `${e.formatKey}/${e.subformat}` : e.formatKey, e.id);
}
const fileRows = allSongFiles.map((f) => {
  const perChip = f.path.startsWith('/data/songs/furnace/') && f.subformat;
  const rowId = f.formatKey ? rowIdFor.get(perChip ? `${f.formatKey}/${f.subformat}` : f.formatKey) ?? null : null;
  return [f.path, rowId] as [string, string | null];
}).sort((a, b) => a[0].localeCompare(b[0]));
writeFileSync(FILES_OUT, `${JSON.stringify({ files: fileRows })}\n`);
console.log(`[song-index] ${fileRows.length} files -> ${relative(ROOT, FILES_OUT)}`);
