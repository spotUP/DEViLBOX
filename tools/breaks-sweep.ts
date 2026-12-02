// Break slicer sweep over real breaks, read in place (never copied or written to).
// Usage: BREAKS_DIR='<dir>[@N]:<dir>[@N]' or BREAKS_LIST=<file of paths, one per line>
//   nice -n 19 npx tsx --tsconfig tsconfig.app.json tools/breaks-sweep.ts [--out <json>] [--only <substring>] [--failed]
// <dir>@N takes a fixed-seed sample of N WAVs of the folder (recursive); without @N, all.
// One row per file, written as each file completes; existing rows are skipped unless --failed / --only.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { BeatSliceAnalyzer, analyzeBreak } from '../src/lib/audio/BeatSliceAnalyzer';
import { DEFAULT_BEAT_SLICE_CONFIG } from '../src/types/beatSlicer';
import { readWav } from '../src/lib/audio/__tests__/readWav';

const args = process.argv.slice(2);
const opt = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const out = opt('--out') ?? 'breaks-sweep.json';
const only = opt('--only');
const failedOnly = args.includes('--failed');

function wavsUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return wavsUnder(path);
    return /\.wav$/i.test(name) && !name.startsWith('._') ? [path] : [];
  }).sort();
}

/** mulberry32: fixed-seed sample, same files every run. */
function sample<T>(items: T[], n: number, seed = 1): T[] {
  let s = seed;
  const rand = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [copy[i], copy[j]] = [copy[j], copy[i]]; }
  return copy.slice(0, n).sort();
}

function inputFiles(): string[] {
  if (process.env.BREAKS_LIST) return readFileSync(process.env.BREAKS_LIST, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
  return (process.env.BREAKS_DIR ?? '').split(':').filter(Boolean).flatMap((entry) => {
    const [dir, n] = entry.split('@');
    if (!existsSync(dir)) return [];
    if (statSync(dir).isFile()) return [dir];
    const all = wavsUnder(dir);
    return n ? sample(all, Number(n)) : all;
  });
}

/** Tempo written in the file name or its folder: "_175bpm", KAN "K..._115_", Zero-G "Jazz Loop 141", "Steppy 168.5/". */
export function filenameBpm(path: string): number | null {
  const inRange = (v: number) => (v >= 60 && v <= 200 ? v : null);
  const stem = basename(path).replace(/\.wav$/i, '').replace(/\s*\([^)]*\)\s*$/, '');
  const tagged = /(\d{2,3}(?:\.\d+)?)\s*bpm/i.exec(stem) ?? /^K[A-Z0-9]+_(\d{2,3})_/.exec(stem);
  if (tagged) return inRange(Number(tagged[1]));
  const trailing = (s: string) => { const m = /\s(\d{2,3}(?:\.\d+)?)$/.exec(s); return m ? inRange(Number(m[1])) : null; };
  return trailing(stem) ?? trailing(basename(dirname(path)));
}

interface Row {
  file: string; sampleRate?: number; durationS?: number; bpm?: number; fileBpm?: number | null; bpmRatio?: number | null;
  bpmFlag?: 'ok' | 'double' | 'half' | 'off' | 'none'; bars?: number; slices?: number; slicesPerBar?: number;
  classes?: Record<string, number>; snareBackbeat?: number; snareOffbeat?: number;
  gridMeanAbs?: number; gridMaxAbs?: number; gridOver025?: number; fails: string[]; error?: string;
}

function sweepOne(file: string): Row {
  const buffer = readWav(file);
  if (!buffer) return { file, fails: [], error: 'not PCM WAV' };
  const a = analyzeBreak(buffer, new BeatSliceAnalyzer(buffer).analyze(DEFAULT_BEAT_SLICE_CONFIG));
  const fileBpm = filenameBpm(file);
  const ratio = fileBpm ? a.bpm / fileBpm : null;
  const near = (r: number, target: number) => Math.abs(r / target - 1) <= 0.02;
  const bpmFlag = ratio === null ? 'none' : near(ratio, 1) ? 'ok' : near(ratio, 2) ? 'double' : near(ratio, 0.5) ? 'half' : 'off';
  const classes: Record<string, number> = { kick: 0, snare: 0, hat: 0, ghost: 0 };
  for (const s of a.slices) classes[s.hitClass]++;
  const snares = a.slices.filter((s) => s.hitClass === 'snare');
  const snareBackbeat = snares.filter((s) => s.step === 4 || s.step === 12).length;
  // Steps 2, 6, 8, 10, 14 carry the ride / hat 8ths in most breaks; a snare there more often than on the backbeat is a ride read as snare.
  const snareOffbeat = snares.filter((s) => [2, 6, 8, 10, 14].includes(s.step)).length;
  const stepFrames = buffer.length / (a.bars * 16);
  const offsets = a.slices.map((s) => { const g = s.startFrame / stepFrames; return Math.abs(g - Math.round(g)); });
  const perBar = a.slices.length / a.bars;
  const fails: string[] = [];
  if (bpmFlag === 'off') fails.push('bpm');
  if (perBar < 5) fails.push('too few slices');
  if (perBar > 20) fails.push('too many slices');
  if (snares.length >= 4 && snareOffbeat > snareBackbeat) fails.push('snare on ride steps');
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  return {
    file, sampleRate: buffer.sampleRate, durationS: r3(buffer.duration), bpm: r3(a.bpm), fileBpm, bpmRatio: ratio === null ? null : r3(ratio),
    bpmFlag, bars: a.bars, slices: a.slices.length, slicesPerBar: r3(perBar), classes, snareBackbeat, snareOffbeat,
    gridMeanAbs: r3(offsets.reduce((s, v) => s + v, 0) / Math.max(1, offsets.length)), gridMaxAbs: r3(Math.max(0, ...offsets)),
    gridOver025: offsets.filter((v) => v > 0.25).length, fails,
  };
}

const rows: Record<string, Row> = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : {};
for (const file of inputFiles()) {
  const prior = rows[file];
  if (only ? !file.includes(only) : failedOnly ? !prior || prior.fails.length === 0 : prior) continue;
  try { rows[file] = sweepOne(file); } catch (e) { rows[file] = { file, fails: ['error'], error: String(e) }; }
  writeFileSync(out, JSON.stringify(rows, null, 1));
  const r = rows[file];
  console.log(`${r.fails.length ? '[FAIL]' : '[OK]'} ${basename(file)}: ${r.bpm ?? '-'} vs ${r.fileBpm ?? '-'} BPM, ${r.bars ?? '-'} bars, ${r.slices ?? '-'} slices ${JSON.stringify(r.classes ?? {})} ${r.fails.join(', ')}${r.error ? ' ' + r.error : ''}`);
}
