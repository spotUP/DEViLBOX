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
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { FORMAT_REGISTRY, detectFormatFromContent } from '../src/lib/import/FormatRegistry';
import { MODLAND_FORMAT, MODLAND_SONG, canonicalFormatKey } from '../src/lib/import/formatIdentity';
import { SONGS_ROOT, dirs, holdsNoSong, listingFor, songGroups, webPath } from './lib/demoSongs';

const ROOT = process.cwd();
const OUT = join(SONGS_ROOT, 'index.json');
/** Every playable corpus file, for the jukebox's file-name search. */
const FILES_OUT = join(SONGS_ROOT, 'files.json');

/** Enough takes to move on when the first file of a format is a bad example —
 *  which happened twice in one night — without shipping 15k names. */
const PER_ENTRY = 6;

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

const entries: Entry[] = [];
/** Registry keys the corpus can actually demonstrate. */
const covered = new Set<string>();

/**
 * Row ids that are no longer listed -> the row that stands for the same format.
 * Verdicts are stored by row id on the tracker, so the jukebox reads the ones
 * given to a merged row through this map.
 */
const aliases: Record<string, string> = {};

interface Found { path: string; nameKey: string | null; formatKey: string | null }

/** songGroups() names a file from its first bytes; a file still unnamed is read whole, as the loader does. */
function wholeFileKey(path: string): string | null {
  return detectFormatFromContent(basename(path).toLowerCase(), new Uint8Array(readFileSync(path)))?.key ?? null;
}

/**
 * Songs not yet added to git. Both index files are committed and the live site
 * serves the committed songs, so a listed uncommitted song would not load there.
 * Ignored folders (nsf) are deployed separately and stay listed.
 */
const notInGit = new Set(
  execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z', SONGS_ROOT], { encoding: 'utf8', maxBuffer: 1 << 28 })
    .split('\0').filter(Boolean).map((f) => join(ROOT, f).normalize('NFC')),
);
if (notInGit.size) console.log(`[song-index] ${notInGit.size} files are not in git and are left out: commit them, then build again`);

const groups = songGroups().map((g) => ({
  ...g,
  files: g.files.filter((f) => !notInGit.has(f.path.normalize('NFC'))).map(({ path, formatKey }): Found => {
    const key = formatKey ?? wholeFileKey(path);
    return { path, nameKey: formatKey, formatKey: key && canonicalFormatKey(key) };
  }),
}));

/**
 * Copies of one song under two names ("tristar cracktro.bss" and
 * "tristar_cracktro.bss") are one test; the first in `files` is listed. The same bytes as
 * two formats (speed fighter.667 and .669) are two tests. A file no format
 * claims is dropped when its bytes are listed under a format.
 */
function repeatedFiles(files: Found[]): Set<string> {
  const bySize = new Map<number, Found[]>();
  for (const f of files) {
    const { size } = statSync(f.path);
    const same = bySize.get(size);
    if (same) same.push(f); else bySize.set(size, [f]);
  }
  const repeated = new Set<string>();
  for (const same of bySize.values()) {
    if (same.length === 1) continue;
    const seen = new Set<string>();
    for (const f of [...same.filter((s) => s.formatKey), ...same.filter((s) => !s.formatKey)]) {
      const hash = createHash('sha1').update(readFileSync(f.path)).digest('hex');
      if (seen.has(f.formatKey ? `${f.formatKey}/${hash}` : hash)) repeated.add(f.path);
      seen.add(`${f.formatKey}/${hash}`).add(hash);
    }
  }
  return repeated;
}

/** Formats found in each top folder. */
const keysInFolder = new Map<string, Set<string>>();
const topFolder = (dirLabel: string): string => dirLabel.split(' / ')[0];
for (const g of groups) {
  const keys = keysInFolder.get(topFolder(g.label)) ?? new Set<string>();
  for (const f of g.files) if (f.formatKey) keys.add(f.formatKey);
  keysInFolder.set(topFolder(g.label), keys);
}

/** Every song file with the format (and chip) it detected as, so a file can be
 *  found by name and reported against its format's row. */
const allSongFiles: Array<{ path: string; formatKey: string | null; subformat?: string }> = [];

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
for (const { label: dirLabel, dir, subformat, files } of groups) {
  const rowId = (key: string | null, several: boolean): string =>
    [dirLabel.replace(/\s*\/\s*/g, '-'), several ? key ?? 'unknown' : null].filter(Boolean).join('-');
  const byFormat = new Map<string | null, string[]>();
  for (const { path, formatKey } of files) {
    const list = byFormat.get(formatKey);
    if (list) list.push(path); else byFormat.set(formatKey, [path]);
    allSongFiles.push({ path: webPath(path), formatKey, ...(subformat ? { subformat } : {}) });
  }

  const several = byFormat.size > 1;
  for (const [formatKey, found] of byFormat) {
    if (formatKey) covered.add(formatKey);
    // Unnamed files in a folder of one format (nsf's tools and ROMs, sonix's
    // scripts) are not a format of their own. They stay in the file-name search.
    if (!formatKey && keysInFolder.get(topFolder(dirLabel))?.size === 1) continue;
    // Tools, ROMs and archives are no row of their own either (owner, 2026-12-20); one possible song keeps the row.
    const group = formatKey ? found : found.filter((f) => !holdsNoSong(f));
    if (!group.length) continue;
    const def = formatKey ? FORMAT_REGISTRY.find((f) => f.key === formatKey) : undefined;
    // Only name the format in the label when the directory holds more than
    // one — otherwise every row would read "ahx / AHX".
    const label = several && def ? `${dirLabel} / ${def.label}` : dirLabel;
    entries.push({
      id: rowId(formatKey, several),
      label,
      formatKey,
      ...(subformat ? { subformat } : {}),
      files: group,
      total: group.length,
      dir: listingFor(dir),
    });
  }
  // The ids this folder's rows had before keys were merged.
  for (const { nameKey, formatKey } of files) {
    if (formatKey && nameKey !== formatKey) aliases[rowId(nameKey, true)] = rowId(formatKey, several);
  }
}

/** Registry formats with nothing in the corpus to prove them. */
const gaps = FORMAT_REGISTRY
  .filter((f) => canonicalFormatKey(f.key) === f.key && !covered.has(f.key))
  .map((f) => ({
    formatKey: f.key,
    label: f.label,
    ...(MODLAND_FORMAT[f.key] ? { modlandFormat: MODLAND_FORMAT[f.key] } : {}),
    ...(MODLAND_SONG[f.key] ? { modlandSong: MODLAND_SONG[f.key] } : {}),
  }))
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
  for (const row of rows) {
    const perChip = row.dir.startsWith('/data/songs/furnace/') && row.subformat;
    const winner = row.formatKey ? best.get(perChip ? `${row.formatKey}/${row.subformat}` : row.formatKey) : undefined;
    if (winner && winner.id !== row.id) aliases[row.id] = winner.id;
  }
  return [...kept, ...best.values()];
}

const deduped = onePerFormat(entries);
// The copy a row offers is the one that stays, so its companions are beside it.
const offered = new Set(deduped.flatMap((e) => e.files));
const allFound = groups.flatMap((g) => g.files);
const repeated = repeatedFiles([
  ...allFound.filter((f) => offered.has(f.path)),
  ...allFound.filter((f) => !offered.has(f.path)),
]);
entries.length = 0;
for (const row of deduped) {
  const songs = row.files.filter((f) => !repeated.has(f));
  if (songs.length) entries.push({ ...row, files: songs.slice(0, PER_ENTRY).map(webPath), total: songs.length });
}
entries.sort((a, b) => a.label.localeCompare(b.label));

const rowOfFormat = new Map<string, string>([
  ...gaps.map((g): [string, string] => [g.formatKey, `modland-${g.formatKey}`]),
  ...entries.flatMap((e): Array<[string, string]> => (e.formatKey ? [[e.formatKey, e.id]] : [])),
]);
for (const { key } of FORMAT_REGISTRY) {
  const id = rowOfFormat.get(canonicalFormatKey(key));
  if (id && id !== `modland-${key}`) aliases[`modland-${key}`] = id;
  // The old formats/ folder had a row per format; its reports still carry those ids.
  if (id) aliases[`formats-${key}`] = id;
}
// Rows of folders that have since been renamed or sorted, with reports on them.
Object.assign(aliases, {
  packed_etc: 'packed-etc',
  pmd: 'pmd-piyoPiyo',
  'composer-670-cdfm': 'composer-670-cdfm-cdfm67',
  'deflemask-DevEd-dmf': 'deflemask-DevEd',
  'formats-SUNTronicTunes-suntronic': 'suntronic-suntronic',
  'modland-uade_emsv6': 'ems-emsv6',
  // Rows that lost a wrong format name when detection began to ask the file itself.
  "ad-lib-Ken's AdLib Music-paulRobotham": "ad-lib-Ken's AdLib Music-unknown",
  'nsf-Music Source Code-dsm': 'nsf-Music Source Code',
  'nsf-Music Source Code-unknown': 'nsf-Music Source Code',
  'nsf-WAV Files-ufo': 'nsf-WAV Files',
});
const listed = new Set([...entries.map((e) => e.id), ...gaps.map((g) => `modland-${g.formatKey}`)]);
for (const id of Object.keys(aliases)) {
  while (aliases[aliases[id]] && !listed.has(aliases[id])) aliases[id] = aliases[aliases[id]];
  if (listed.has(id) || !listed.has(aliases[id])) delete aliases[id];
}

// The folder listings are read from disk too, so they need the same filter.
const committed = (dir: string) => (name: string) => !notInGitWeb.has(`${dir}/${name}`.normalize('NFC'));
const notInGitWeb = new Set([...notInGit].map(webPath));
for (const [dir, listing] of Object.entries(dirs)) {
  listing.siblings = listing.siblings.filter(committed(dir));
  for (const [sub, names] of Object.entries(listing.subdirs ?? {})) listing.subdirs[sub] = names.filter(committed(`${dir}/${sub}`));
}

writeFileSync(OUT, `${JSON.stringify({
  generated: new Date().toISOString(),
  perEntry: PER_ENTRY,
  covered: covered.size,
  entries,
  dirs,
  gaps,
  aliases,
}, null, 2)}\n`);

console.log(
  `[song-index] ${entries.length} rows (${covered.size} formats with a local song, `
  + `${gaps.filter((g) => g.modlandFormat).length} through Modland, ${gaps.filter((g) => !g.modlandFormat).length} without a song) → ${relative(ROOT, OUT)}`,
);

/**
 * The file index: [web path, row id] for every song file, the row id being the
 * one-per-format row the file belongs to (Furnace: per chip), or null when the
 * registry cannot name the file. Not folded into index.json: the jukebox loads
 * that at once, and this one only when somebody types a file name.
 */
const repeatedPaths = new Set([...repeated].map(webPath));
const rowIdFor = new Map<string, string>();
for (const e of entries) {
  if (!e.formatKey) continue;
  const perChip = e.dir.startsWith('/data/songs/furnace/') && e.subformat;
  rowIdFor.set(perChip ? `${e.formatKey}/${e.subformat}` : e.formatKey, e.id);
}
const fileRows = allSongFiles.filter((f) => !repeatedPaths.has(f.path)).map((f) => {
  const perChip = f.path.startsWith('/data/songs/furnace/') && f.subformat;
  const rowId = f.formatKey ? rowIdFor.get(perChip ? `${f.formatKey}/${f.subformat}` : f.formatKey) ?? null : null;
  return [f.path, rowId] as [string, string | null];
}).sort((a, b) => a[0].localeCompare(b[0]));
writeFileSync(FILES_OUT, `${JSON.stringify({ files: fileRows })}\n`);
console.log(`[song-index] ${fileRows.length} files (${repeated.size} repeats left out) -> ${relative(ROOT, FILES_OUT)}`);
