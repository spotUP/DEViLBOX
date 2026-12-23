#!/usr/bin/env npx tsx
/**
 * gsf-render-check.ts - does every GSF song of the local collection play?
 *
 * Headless, silent: the app's own detection, companion resolver and parser, then public/gsf/Gsf.wasm (the build the
 * worklet runs) renders the whole song, length and fade included. The first 10 seconds are rendered at 44100 Hz too:
 * the loudness curves of the two rates must match, or the song runs at a rate-dependent speed. Verdicts:
 *   PLAYS | SILENT | REFUSED (reason) | CRASHED (reason) | SPEED (curves differ) | LENGTH (does not end at its tags)
 *
 *   nice -n 19 npx tsx --tsconfig tsconfig.app.json tools/gsf-render-check.ts [--only a,b] [--failed] [--fresh]
 * Rows are written as they complete to test-data/gsf-render-check.json; a rerun does only what is missing.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { detectFormatFromContent } from '../src/lib/import/FormatRegistry';
import { listingFromRelativePaths, resolveCompanions } from '../src/lib/import/companionResolver';
import { parseGsfFile } from '../src/lib/import/formats/GsfParser';

const root = path.resolve(import.meta.dirname, '..');
const corpus = path.join(root, 'public/data/songs/nsf');
const outFile = path.join(root, 'test-data/gsf-render-check.json');
const RATE = 48000;
const BLOCK = 0.05; // seconds per point of the loudness curve
const COMPARE = 10; // seconds compared between the two rates

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
const failedOnly = args.includes('--failed');

interface Row { verdict: string; reason?: string; peak?: number; seconds?: number; expected?: number; timesRealTime?: number; rateMatch?: number }
const rows: Record<string, Row> = !args.includes('--fresh') && existsSync(outFile) ? JSON.parse(readFileSync(outFile, 'utf8')) as Record<string, Row> : {};

interface GsfModule {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(n: number): number; _free(p: number): void;
  _gsf_open(p: number, n: number, rate: number): number; _gsf_close(): void; _gsf_error(): number;
  _gsf_render(p: number, frames: number): number; _gsf_length_ms(): number; _gsf_fade_ms(): number;
  UTF8ToString(p: number): string;
}
const js = readFileSync(path.join(root, 'public/gsf/Gsf.js'), 'utf8');
const create = new Function(`${js}; return createGsf;`)() as (o: object) => Promise<GsfModule>;
let mod: GsfModule | null = null;

/** Loudness per BLOCK and the peak, until the song ends or `limit` seconds are done. */
function render(m: GsfModule, song: Uint8Array, rate: number, limit: number): { curve: number[]; peak: number; seconds: number; expected: number } {
  const p = m._malloc(song.length);
  m.HEAPU8.set(song, p);
  const ok = m._gsf_open(p, song.length, rate);
  m._free(p);
  if (!ok) throw new Error(`REFUSED ${m.UTF8ToString(m._gsf_error())}`);
  const expected = (m._gsf_length_ms() + m._gsf_fade_ms()) / 1000;
  const block = Math.round(rate * BLOCK);
  const out = m._malloc(block * 8);
  const curve: number[] = [];
  let peak = 0;
  let frames = 0;
  while (frames < limit * rate) {
    const got = m._gsf_render(out, block);
    let energy = 0;
    for (const v of m.HEAPF32.subarray(out >> 2, (out >> 2) + got * 2)) { energy += v * v; peak = Math.max(peak, Math.abs(v)); }
    curve.push(Math.sqrt(energy / (block * 2)));
    frames += got;
    if (got < block) break;
  }
  m._free(out);
  m._gsf_close();
  return { curve, peak, seconds: frames / rate, expected };
}

/** Pearson correlation; a flat curve matches a flat curve. */
function match(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  const mean = (x: number[]): number => x.slice(0, n).reduce((s, v) => s + v, 0) / n;
  const [ma, mb] = [mean(a), mean(b)];
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
  return aa * bb > 0 ? ab / Math.sqrt(aa * bb) : Number(aa === bb);
}

async function check(rel: string): Promise<Row> {
  const full = path.join(corpus, rel);
  const name = path.basename(rel);
  const bytes = new Uint8Array(readFileSync(full));
  try {
    const key = detectFormatFromContent(name.toLowerCase(), bytes)?.key;
    if (key !== 'gsf') return { verdict: 'REFUSED', reason: `detected as ${key}` };
    const companions = new Map(resolveCompanions(name, listingFromRelativePaths(readdirSync(path.dirname(full)))).companions
      .map((c) => [c, new Uint8Array(readFileSync(path.join(path.dirname(full), c))).buffer]));
    const song = new Uint8Array(parseGsfFile(bytes.buffer, name, companions).gsfFileData!);
    mod ??= await create({ wasmBinary: readFileSync(path.join(root, 'public/gsf/Gsf.wasm')), print: () => {}, printErr: () => {} });
    const other = render(mod, song, 44100, COMPARE);
    const started = performance.now();
    const whole = render(mod, song, RATE, 3600);
    const took = (performance.now() - started) / 1000;
    const row = {
      peak: +whole.peak.toFixed(3), seconds: +whole.seconds.toFixed(3), expected: whole.expected,
      timesRealTime: +(whole.seconds / took).toFixed(1), rateMatch: +match(whole.curve.slice(0, other.curve.length), other.curve).toFixed(3),
    };
    const verdict = whole.peak < 0.01 ? 'SILENT' : Math.abs(whole.seconds - whole.expected) > 0.1 ? 'LENGTH' : row.rateMatch < 0.95 ? 'SPEED' : 'PLAYS';
    return { verdict, ...row };
  } catch (e) {
    const reason = String(e instanceof Error ? e.message : e).slice(0, 160);
    if (reason.startsWith('REFUSED ') || (e instanceof Error && e.name === 'FormatRefusedError')) return { verdict: 'REFUSED', reason };
    mod = null; // an abort poisons the instance
    return { verdict: 'CRASHED', reason };
  }
}

const files = readdirSync(corpus, { recursive: true, encoding: 'utf8' }).filter((f) => /\.(mini)?gsf$/i.test(f)).sort();
for (const rel of files) {
  if (only ? !only.some((o) => rel.includes(o)) : failedOnly ? rows[rel]?.verdict === 'PLAYS' : rows[rel]) continue;
  rows[rel] = await check(rel);
  writeFileSync(outFile, JSON.stringify(rows, null, 1));
}
const tally: Record<string, number> = {};
for (const r of Object.values(rows)) tally[r.verdict] = (tally[r.verdict] ?? 0) + 1;
console.log(files.length, 'songs', JSON.stringify(tally));
