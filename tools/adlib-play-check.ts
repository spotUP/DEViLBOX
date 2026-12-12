#!/usr/bin/env npx tsx
/**
 * adlib-play-check.ts — does every AdLib/OPL song in the corpus play?
 *
 * Headless, silent: routes each file under public/data/songs/ad-lib through the
 * app's own classifySong(), resolves companions with the app's companionResolver,
 * then loads it into public/adplug/AdPlugPlayer.wasm (the same build the worklet
 * runs) and renders SECS seconds into a buffer. Verdicts:
 *   PLAYS      peak above the noise floor
 *   SILENT     loaded, rendered, nothing audible
 *   REFUSED    adplug_load returned < 0 (no player took it)
 *   CRASHED    the WASM threw
 *   ROUTED:<k> the app does not give this file to AdPlug (k = classifySong kind)
 *   COMPANION  a sidecar file (.ins/.bnk/.003/...), not a song
 *
 *   nice -n 19 npx tsx --tsconfig tsconfig.app.json tools/adlib-play-check.ts [--only a,b] [--failed] [--fresh]
 * Rows are written as they complete to test-data/adlib-play-check.json.
 */
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { isAdPlugWasmFormat } from '../src/lib/import/adplugFormats';
import { detectFormatFromContent, isSongByName, isSupportedByHeader } from '../src/lib/import/FormatRegistry';
import { resolveCompanions, listingFromRelativePaths } from '../src/lib/import/companionResolver';

const root = path.resolve(import.meta.dirname, '..');
const corpus = path.join(root, 'public/data/songs/ad-lib');
const outFile = path.join(root, 'test-data/adlib-play-check.json');
const SECS = 8;
const RATE = 48000;
const COMPANION_EXT = /\.(ins|bnk|003|txt|dat|cal|snm)$/i;

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
const failedOnly = args.includes('--failed');
const fresh = args.includes('--fresh');

interface Row { verdict: string; peak?: number; secs?: number; type?: string; companions?: string[] }
const rows: Record<string, Row> = !fresh && existsSync(outFile) ? JSON.parse(readFileSync(outFile, 'utf8')) : {};
const save = () => { mkdirSync(path.dirname(outFile), { recursive: true }); writeFileSync(outFile, JSON.stringify(rows, null, 1)); };

interface M {
  HEAPU8: Uint8Array; HEAP16: Int16Array;
  _malloc(n: number): number; _free(p: number): void;
  _adplug_init(r: number): number; _adplug_shutdown(): void;
  _adplug_add_companion(p: number, n: number, name: number): void;
  _adplug_load(p: number, n: number, name: number): number;
  _adplug_render(p: number, frames: number): number;
  _adplug_get_type(): number; UTF8ToString(p: number): string;
}
let mod: M | null = null;
async function getModule(): Promise<M> {
  if (mod) return mod;
  const js = readFileSync(path.join(root, 'public/adplug/AdPlugPlayer.js'), 'utf8');
  const factory = new Function(js + '; return createAdPlugPlayer;')() as (o: object) => Promise<M>;
  mod = await factory({ wasmBinary: readFileSync(path.join(root, 'public/adplug/AdPlugPlayer.wasm')), print: () => {}, printErr: () => {} });
  mod._adplug_init(RATE);
  return mod;
}
function cstr(m: M, s: string): number {
  const b = new TextEncoder().encode(s);
  const p = m._malloc(b.length + 1); m.HEAPU8.set(b, p); m.HEAPU8[p + b.length] = 0; return p;
}
function put(m: M, data: Uint8Array): number { const p = m._malloc(data.length); m.HEAPU8.set(data, p); return p; }

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

async function check(file: string): Promise<Row> {
  const name = path.basename(file);
  if (COMPANION_EXT.test(name)) return { verdict: 'COMPANION' };
  const bytes = readFileSync(file);
  // classifySong()'s AdPlug rule (openSong.ts pulls the whole app graph, so it is mirrored, not imported)
  const lower = name.toLowerCase();
  const byContent = detectFormatFromContent(lower, new Uint8Array(bytes));
  if (!(isAdPlugWasmFormat(lower) && (byContent?.key ?? 'adplug') === 'adplug')) {
    const known = isSongByName(lower) || isSupportedByHeader(new Uint8Array(bytes), name);
    return { verdict: `ROUTED:${known ? byContent?.key ?? 'module' : 'unopened'}` };
  }
  const dir = path.dirname(file);
  const comps = resolveCompanions(name, listingFromRelativePaths(readdirSync(dir))).companions;
  const m = await getModule();
  try {
    for (const c of comps) {
      const d = readFileSync(path.join(dir, c));
      const p = put(m, d); const n = cstr(m, c);
      m._adplug_add_companion(p, d.length, n); m._free(p); m._free(n);
    }
    const p = put(m, bytes); const n = cstr(m, name);
    const ok = m._adplug_load(p, bytes.length, n); m._free(p); m._free(n);
    if (ok < 0) return { verdict: 'REFUSED', companions: comps };
    const type = m.UTF8ToString(m._adplug_get_type());
    const CH = 4096; const buf = m._malloc(CH * 4);
    let peak = 0; let frames = 0;
    while (frames < SECS * RATE) {
      const got = m._adplug_render(buf, CH);
      const h = m.HEAP16.subarray(buf >> 1, (buf >> 1) + got * 2);
      for (let i = 0; i < h.length; i++) { const a = Math.abs(h[i]); if (a > peak) peak = a; }
      frames += got;
      if (got < CH) break;
    }
    m._free(buf);
    return { verdict: peak > 64 ? 'PLAYS' : 'SILENT', peak, secs: +(frames / RATE).toFixed(2), type, companions: comps };
  } catch (e) {
    mod = null; // an abort poisons the instance
    return { verdict: 'CRASHED', type: String(e).slice(0, 120), companions: comps };
  }
}

const files = walk(corpus).map((f) => path.relative(corpus, f)).sort();
for (const rel of files) {
  if (only && !only.some((o) => rel.includes(o))) continue;
  if (failedOnly && rows[rel] && rows[rel].verdict === 'PLAYS') continue;
  if (!failedOnly && !only && rows[rel]) continue;
  rows[rel] = await check(path.join(corpus, rel));
  save();
}
const tally: Record<string, number> = {};
for (const r of Object.values(rows)) tally[r.verdict] = (tally[r.verdict] ?? 0) + 1;
console.log(JSON.stringify(tally));
