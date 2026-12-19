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
import { writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { FORMAT_REGISTRY } from '../src/lib/import/FormatRegistry';
import { SONGS_ROOT, dirs, listingFor, songGroups, webPath } from './lib/demoSongs';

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
for (const { label: dirLabel, dir, subformat, files } of songGroups()) {
  const byFormat = new Map<string | null, string[]>();
  for (const { path, formatKey } of files) {
    const list = byFormat.get(formatKey);
    if (list) list.push(path); else byFormat.set(formatKey, [path]);
    allSongFiles.push({ path: webPath(path), formatKey, ...(subformat ? { subformat } : {}) });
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
