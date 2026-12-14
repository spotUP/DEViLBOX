#!/usr/bin/env npx tsx
/**
 * bundle-format-docs.ts - build public/data/format-docs/ (user manuals shown by the Help button).
 *
 * Inputs (all under thoughts/shared/design/format-docs/):
 *   INVENTORY.md   registry id -> HDF doc file
 *   hdf/           repo copy of the HDF docs (filled from RAW_DIR when that still exists)
 *   web/<id>/      web docs; WEB.md marks the modland specs
 * Output: public/data/format-docs/<id>/<file>.txt + index.json. Re-run any time; it rewrites the output.
 *
 *   npx tsx tools/bundle-format-docs.ts [raw-dir]
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { addEntry, decodeDoc, htmlTitle, htmlToText, stripAmigaGuide, type FormatDocEntry } from '../src/lib/formatDocs/convert';

const ROOT = join(import.meta.dirname, '..');
const DOCS = join(ROOT, 'thoughts/shared/design/format-docs');
const HDF = join(DOCS, 'hdf');
const OUT = join(ROOT, 'public/data/format-docs');
const RAW = process.argv[2] ?? '/private/tmp/claude-501/s/530334445417/scratchpad/format-docs/raw';
const MIN_BYTES = 60; // FutureComposerBSI.doc is a 55-byte pointer

interface HdfRow { id: string; rel: string; german: boolean }

function parseInventory(): HdfRow[] {
  const rows: HdfRow[] = [];
  for (const line of readFileSync(join(DOCS, 'INVENTORY.md'), 'utf8').split('\n')) {
    if (line.startsWith('## Docs in image not mapped')) break;
    const c = line.split('|').map((s) => s.trim());
    if (c.length < 8 || !c[3]?.startsWith('raw/')) continue;
    rows.push({ id: c[1], rel: c[3].slice(4), german: /German/.test(c[6]) });
  }
  return rows;
}

function cleanName(rel: string): string {
  return basename(rel).replace(/^.*__/, '');
}

function toText(file: string, bytes: Uint8Array): string {
  let t = decodeDoc(bytes);
  if (/\.html?$/i.test(file)) t = htmlToText(t);
  else if (/\.guide$/i.test(file) || t.startsWith('@database')) t = stripAmigaGuide(t);
  return t;
}

// Owner decision 2026-12-14: these "high for X; partial for Y" derived docs ship flagged partial.
const PARTIAL_OK = new Set(
  'actionamics anders0land chuckBiscuits forgottenWorlds glueMon mmdc paulRobotham paulShields paulSummers piyoPiyo robHubbardST soundMaster specialFX speedySystem steveBarrett sunTronic tfmx7v thomasHermann tme tronic'.split(' '),
);

function main(): void {
  const rows = parseInventory();
  if (existsSync(RAW)) for (const r of rows) {
    if (existsSync(join(RAW, r.rel))) cpSync(join(RAW, r.rel), join(HDF, r.rel), { recursive: true });
  } else if (!existsSync(HDF)) throw new Error(`no raw dir (${RAW}) and no repo copy (${HDF})`);

  rmSync(OUT, { recursive: true, force: true });
  const index: Record<string, FormatDocEntry[]> = {};
  const emit = (id: string, name: string, text: string, e: Omit<FormatDocEntry, 'file'>): void => {
    mkdirSync(join(OUT, id), { recursive: true });
    const safe = name.replace(/[^\w.() &,'-]+/g, '_');
    const file = `${id}/${safe}${/\.txt$/i.test(safe) ? '' : '.txt'}`;
    writeFileSync(join(OUT, file), text);
    addEntry(index, id, { ...e, file });
  };

  for (const r of rows) {
    const p = join(HDF, r.rel);
    if (!existsSync(p)) { console.warn(`[WARN] missing ${r.rel}`); continue; }
    const bytes = readFileSync(p);
    if (bytes.length < MIN_BYTES) continue;
    emit(r.id, cleanName(r.rel), toText(r.rel, bytes), { title: cleanName(r.rel), source: 'hdf', language: r.german ? 'de' : 'en' });
  }

  const german = new Set<string>(); // web files WEB.md marks GERMAN
  const specs = new Set<string>(); // "<id>/<file>" rows WEB.md marks as modland format specs
  for (const line of readFileSync(join(DOCS, 'WEB.md'), 'utf8').split('\n')) {
    const c = line.split('|').map((s) => s.trim());
    if (c.length < 7 || !c[4].startsWith('web/')) continue;
    if (/\(spec\)/.test(c[2])) specs.add(c[4].slice(4));
    if (/GERMAN/.test(c[2])) german.add(c[4].slice(4));
  }
  const webDir = join(DOCS, 'web');
  for (const id of existsSync(webDir) ? readdirSync(webDir) : []) {
    const files = readdirSync(join(webDir, id), { recursive: true, encoding: 'utf8' }).sort();
    for (const f of files) {
      if (!/\.(txt|md|html?|guide)$/i.test(f)) continue;
      const bytes = readFileSync(join(webDir, id, f));
      const raw = decodeDoc(bytes);
      const stem = basename(f, extname(f));
      const title = /\.html?$/i.test(f) ? htmlTitle(raw) ?? stem : specs.has(`${id}/${f}`) ? `Format specification: ${stem}` : stem;
      emit(id, f.replace(/\//g, '__'), toText(f, bytes), { title, source: 'web', language: german.has(`${id}/${f}`) ? 'de' : 'en' });
    }
  }

  // Derived docs (our own reading of the code): plain "Confidence: high." ships as is, PARTIAL_OK ids ship flagged partial; never over an existing set.
  const derivedDir = join(DOCS, 'derived');
  for (const id of existsSync(derivedDir) ? readdirSync(derivedDir).sort() : []) {
    const p = join(derivedDir, id, `${id}.md`);
    if (id.startsWith('batch-') || !existsSync(p) || index[id]) continue;
    const text = readFileSync(p, 'utf8');
    const plainHigh = /^Confidence:\s*high\./m.test(text.split('\n').slice(0, 30).join('\n'));
    const partial = PARTIAL_OK.has(id);
    if (!plainHigh && !partial) continue;
    emit(id, `${id}.md`, text, { title: `Format notes (derived from the player code): ${id}`, source: 'derived', language: 'en', ...(partial ? { partial: true } : {}) });
  }

  const sorted = Object.fromEntries(Object.entries(index).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(join(OUT, 'index.json'), JSON.stringify(sorted, null, 1) + '\n');
  console.log(`[OK] ${Object.keys(sorted).length} ids, ${Object.values(sorted).flat().length} docs -> ${OUT}`);
}

main();
