// Census: which corpus songs are truly editable (grid edit reaches export)?
// DOM-bound rows (it/s3m/xm/psm, soundMon/hippelCoSo via Tone): `CENSUS_ONLY=it,s3m nice -n 19 npx vitest run src/lib/export/__tests__/editabilityCensusRows.test.ts --maxWorkers=2` (same env as the exporter tests).
// Usage: nice -n 19 npx tsx --tsconfig tsconfig.app.json tools/editability-census.ts [--only <substr>] [--all] [--failed] (relaunches itself in that vitest wrapper)
// Default = first indexed song per format directory (--all = every indexed song; companions never). Results: test-data/editability-census.json (resumable; recorded rows skipped).
// Row: formatId (songFormatId) | registered (EditableFormatRegistry) | exporter route | nonEmpty cells | roundtrip (byte-exact / differs / fur-roundtrip / fur-differs / no-exporter / export-error / refused / parse-error).
// refused = the loader refuses the file on purpose (FormatRefusedError: no player for it); every other load failure stays parse-error.
// Reuses parseAs + exporters from the exporter round-trip harness. LIMIT: roundtrip is the unedited export; an edit-reaches-export check stays in the per-format *Editable tests.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIR = 'public/data/songs';
const OUT = path.join(ROOT, 'test-data/editability-census.json');
const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : process.env.CENSUS_ONLY;
const ALL = args.includes('--all') || !!process.env.CENSUS_ALL;
const FAILED = args.includes('--failed') || !!process.env.CENSUS_FAILED;

interface Row { file: string; formatId: string; registered: boolean; route: string; cells: number; roundtrip: string; error?: string; diff?: string }

// Song list = the song index (scripts/build-song-index.ts): companions (SMPL.*, *.ip.l, instr/ banks, sample files) are already
// paired off by the loader's own resolver, so they are not measured as songs. Key: the format directory (one dir per format).
const songFiles = (): string[] => (JSON.parse(readFileSync(path.join(ROOT, DIR, 'files.json'), 'utf8')) as { files: [string, string | null][] })
  .files.map(([p]) => `public${p}`);
const keyOf = (rel: string): string => rel.split('/')[3];

/** Notes of every channel per order position: the grid a reload must give back (padding rows and empty channels ignored).
 *  shortcut: notes only; instrument ids and effects are renumbered/translated by the .fur writer, compare them when it keeps them 1:1. */
const gridKey = (s: { patterns: { channels: { rows: { note: number }[] }[] }[]; songPositions: number[] }): string =>
  s.songPositions.map((p) => (s.patterns[p]?.channels ?? []).map((c, i) => { const n = c.rows.filter((r) => r.note).map((r) => r.note).join(','); return n && `${i}:${n}`; }).filter(Boolean).join('|')).join('/');

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

export async function measure(rel: string): Promise<Row> {
  const { parseAs, readFixture, runDescriptorExporter, invokeLayoutExport, normalizeExport } = await import('../src/lib/export/__tests__/exporterHarness.shared');
  const { songFormatId, getEditableFormat } = await import('../src/lib/formats/EditableFormatRegistry');
  await import('../src/lib/formats/EditableFormatRegistry.builtins');
  const { LAYOUT_EXPORTERS } = await import('../src/lib/export/nativeExportRouter');
  const base: Row = { file: rel, formatId: '', registered: false, route: 'none', cells: 0, roundtrip: 'parse-error' };
  let raw: Uint8Array;
  let song;
  // Export backfills module bytes from the format store (the app's load always rewrites it); a row parsed outside the
  // stores would otherwise export the previous openSong row's bytes (BOOM's SidMon1 file under 4 other songs).
  (await import('../src/stores/useFormatStore')).useFormatStore.getState().reset();
  // The product's one load path first (parseModuleToSong); the harness dispatch only where that path needs a browser.
  try {
    raw = readFixture(rel);
    try {
      // Partners beside the song (SMPL.<tune>, *.ip.l ...) read the way the app's bundled-song open reads them.
      const { acquire, acquireNeighbourCompanions } = await import('../src/lib/song/acquireSource');
      const { directoryOfFile } = await import('../src/lib/import/companionFetch');
      const near = await acquireNeighbourCompanions(path.basename(rel), directoryOfFile(rel.replace(/^public\//, '')), raw.slice().buffer);
      // The app's acquire: a song zip (SOAMC Sonix rips) opens as the module it holds, with its partners from the zip.
      const { file, companions } = await acquire({ kind: 'file', file: new File([raw.slice()], path.basename(rel)), companions: near }, false);
      // Export compares against the module the song was parsed from, not the zip around it.
      if (file.name !== path.basename(rel)) raw = new Uint8Array(await file.arrayBuffer());
      // Song kinds the app opens outside parseModuleToSong (sunvox, v2m, td-3, GoatTracker, project, header rips):
      // open them as the app does (openSong), then read the song back from the stores the export reads.
      const { classifySong, openSong } = await import('../src/lib/song/openSong');
      const kind = await classifySong(file);
      if (kind && kind !== 'module') {
        const r = await openSong({ kind: 'file', file, companions }, { origin: 'mcp', start: false, interactive: false });
        if (!r.ok) throw new Error(`openSong ${kind}: ${r.error}`);
        const { liveTrackerSong } = await import('../src/lib/song/liveSong');
        song = liveTrackerSong();
      } else {
        const { parseModuleToSong } = await import('../src/lib/import/parseModuleToSong');
        song = await parseModuleToSong(file, undefined, undefined, undefined, companions);
      }
    } catch (e) {
      try { song = await parseAs(rel, raw); } catch {
        return { ...base, ...((e as Error).name === 'FormatRefusedError' && { roundtrip: 'refused' }), error: `product: ${String((e as Error).message).slice(0, 110)}` };
      }
    }
  } catch (e) { return { ...base, error: String((e as Error).message).slice(0, 120) }; }
  // The edit baseline the app's load sets (applySong); without it a layout patch diffs against the previous row's grid.
  const { baselineOf, extraBaselineOf, setGridBaseline } = await import('../src/lib/song/gridBaseline');
  setGridBaseline(baselineOf(song.patterns), extraBaselineOf(song.patterns));
  const formatId = songFormatId(song);
  const d = formatId ? getEditableFormat(formatId) : undefined;
  const cells = song.patterns.reduce((n, p) => n + p.channels.reduce((m, c) => m + c.rows.filter((r) => r.note || r.instrument || r.effTyp || r.eff).length, 0), 0);
  const row: Row = { ...base, formatId, registered: !!d, cells, roundtrip: 'no-exporter' };
  try {
    let out: Uint8Array | undefined;
    // The song the app's export hands every exporter: module bytes put back under the fields exporters read (a song on
    // nuade holds its module in nuadeFileData; Dave Lowe, Sean Conran, Ben Daglish SID read uadeEditableFileData).
    const { resolveNativeExportSong } = await import('../src/lib/export/nativeExportRouter');
    const resolved = await resolveNativeExportSong(song);
    const exportSong = resolved && resolved !== 'cinter' ? resolved : song;
    if (d?.exporter) { row.route = 'descriptor'; out = await runDescriptorExporter(d, exportSong); }
    else if (formatId && LAYOUT_EXPORTERS[formatId]) { row.route = 'layout'; out = await invokeLayoutExport(formatId, exportSong); }
    else {
      const { exportNativeSong } = await import('../src/lib/export/nativeExportRouter'); // the app's own dispatch (Hively, FC, MED ...)
      const r = await exportNativeSong(song);
      if (r) { row.route = `native ${r.filename}`; out = await normalizeExport(r); } // the file name says which writer ran
      // Chip dumps export their edits as a .fur for the same chip (owner 2026-12-12): exportable = the .fur reloads to the same grid.
      if (out && r?.filename.endsWith('.fur') && !rel.endsWith('.fur')) {
        const { parseModuleToSong } = await import('../src/lib/import/parseModuleToSong');
        const back = await parseModuleToSong(new File([out.slice()], r.filename));
        row.route = 'fur';
        row.roundtrip = gridKey(back) === gridKey(song) ? 'fur-roundtrip' : 'fur-differs';
        return row;
      }
    }
    if (out) {
      if (process.env.CENSUS_DUMP) writeFileSync(path.join(process.env.CENSUS_DUMP, `${path.basename(rel)}.export`), out);
      row.roundtrip = same(out, raw) ? 'byte-exact' : 'differs';
      if (row.roundtrip === 'differs') { let i = 0; while (i < out.length && i < raw.length && out[i] === raw[i]) i++; row.diff = `first diff at 0x${i.toString(16)} (export ${out.length} B, original ${raw.length} B)`; }
    }
  } catch (e) { row.roundtrip = 'export-error'; row.error = String((e as Error).message).slice(0, 120); }
  return row;
}

export async function main() {
  const rows: Record<string, Row> = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
  let files = songFiles();
  const indexed = new Set(files);
  for (const f of Object.keys(rows)) if (!indexed.has(f)) delete rows[f]; // moved, removed, or no longer indexed as a song
  if (!ALL) { const seen = new Set<string>(); files = files.filter((f) => { const k = keyOf(f); if (seen.has(k)) return false; seen.add(k); return true; }); }
  if (only) files = files.filter((f) => only.split(',').some((o) => f.includes(o)));
  if (FAILED) files = files.filter((f) => rows[f] && !['byte-exact'].includes(rows[f].roundtrip));
  console.log(`${files.length} songs (${ALL ? 'all' : 'one per key'})`);
  mkdirSync(path.dirname(OUT), { recursive: true });
  for (const f of files) {
    if (rows[f] && !only && !FAILED) continue;
    rows[f] = await measure(f);
    writeFileSync(OUT, JSON.stringify(rows, null, 1));
  }
  const v = Object.values(rows);
  const c = (k: string) => v.filter((r) => r.roundtrip === k).length;
  console.log(`rows ${v.length}: byte-exact ${c('byte-exact')}, fur-roundtrip ${c('fur-roundtrip')}, fur-differs ${c('fur-differs')}, differs ${c('differs')}, no-exporter ${c('no-exporter')}, export-error ${c('export-error')}, refused ${c('refused')}, parse-error ${c('parse-error')}`);
}
// Rows run only inside the vitest wrapper (happy-dom, Web Audio, Vite's import.meta.env). Bare tsx has no import.meta.env,
// so the product load path (companionFetch -> serverFS -> apiBase) threw on import and 21 rows were recorded as parse-error.
if (!process.env.VITEST) {
  const env = { ...process.env, CENSUS_RUN: '1', ...(only && { CENSUS_ONLY: only }),...(ALL && { CENSUS_ALL: '1' }), ...(FAILED && { CENSUS_FAILED: '1' }) };
  const test = 'src/lib/export/__tests__/editabilityCensusRows.test.ts';
  const r = spawnSync('nice', ['-n', '19', 'npx', 'vitest', 'run', test, '--maxWorkers=2'], { cwd: ROOT, env, stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
