/**
 * Render the guided-tour narration with Kokoro-82M at build time.
 *
 *   nice -n 19 npx tsx tools/render-tour-narration.ts            # render missing/changed clips
 *   ... --only <stepId>    re-render one step
 *   ... --force            re-render every Kokoro step
 *   ... --prune            delete clips no longer referenced by the manifest
 *   ... --check            no model: fail if any Kokoro step's clip is missing or stale (CI)
 *
 * Step text comes from src/engine/tour/tourScript.ts, read with the TypeScript
 * compiler API (the module imports stores and holds closures, so it is not imported).
 * Model files live in the git-ignored tools/.cache/kokoro/ (see the plan
 * thoughts/shared/plans/2026-12-15-tutorial-narration-kokoro.md, section 4).
 * Output: public/tour/narration/<hash16>.webm (Opus 32 kbit/s mono) + manifest.json.
 */
import ts from 'typescript';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applySpokenForms } from '../src/engine/tour/spokenForms';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT_FILE = path.join(ROOT, 'src/engine/tour/tourScript.ts');
const OUT_DIR = path.join(ROOT, 'public/tour/narration');
const MANIFEST_FILE = path.join(OUT_DIR, 'manifest.json');
const MODEL_CACHE = path.join(ROOT, 'tools/.cache/kokoro');
const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const MODEL_FILE = 'onnx/model.onnx';
const DTYPE = 'fp32';
const VOICE = 'af_heart';
const SPEED = 1;
const SAMPLE_RATE = 24000;
const FFMPEG = existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg';

export interface ScriptStep { id: string; narration: string; narrator: 'kokoro' | 'dectalk' }
interface ManifestEntry { file: string; text: string; durationSec: number }
interface Manifest { model: string; dtype: string; voice: string; speed: number; steps: Record<string, ManifestEntry> }

/** Read id / narration / narrator of every TOUR_SCRIPT element; non-literal narration is a hard error. */
export function readTourSteps(source: string): ScriptStep[] {
  const sf = ts.createSourceFile(SCRIPT_FILE, source, ts.ScriptTarget.Latest, true);
  let arr: ts.ArrayLiteralExpression | undefined;
  const visit = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n) && n.name.getText(sf) === 'TOUR_SCRIPT' && n.initializer && ts.isArrayLiteralExpression(n.initializer)) arr = n.initializer;
    else ts.forEachChild(n, visit);
  };
  visit(sf);
  if (!arr) throw new Error('TOUR_SCRIPT array literal not found in tourScript.ts');
  return arr.elements.map((el, i) => {
    if (!ts.isObjectLiteralExpression(el)) throw new Error(`TOUR_SCRIPT[${i}] is not an object literal`);
    const props: Record<string, ts.Expression> = {};
    for (const p of el.properties) if (ts.isPropertyAssignment(p)) props[p.name.getText(sf)] = p.initializer;
    const str = (key: string): string | undefined => {
      const e = props[key];
      if (!e) return undefined;
      if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text;
      throw new Error(`TOUR_SCRIPT[${i}] ${key} is not a plain string literal`);
    };
    const id = str('id');
    if (!id) throw new Error(`TOUR_SCRIPT[${i}] has no id`);
    let narration: string | undefined;
    try { narration = str('narration'); } catch { throw new Error(`step ${id}: narration is not a plain string literal`); }
    return { id, narration: narration ?? '', narrator: str('narrator') === 'dectalk' ? 'dectalk' : 'kokoro' };
  });
}

function clipName(spokenText: string): string {
  const h = createHash('sha256').update(`${path.basename(MODEL_FILE)}|${DTYPE}|${VOICE}|${SPEED}|${spokenText}`).digest('hex');
  return `${h.slice(0, 16)}.webm`;
}

function loadManifest(): Manifest | null {
  return existsSync(MANIFEST_FILE) ? JSON.parse(readFileSync(MANIFEST_FILE, 'utf8')) as Manifest : null;
}

function encodeWebm(samples: Float32Array, outFile: string): void {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'f32le', '-ar', String(SAMPLE_RATE), '-ac', '1', '-i', 'pipe:0',
    '-c:a', 'libopus', '-b:a', '32k', '-application', 'voip', '-ac', '1', '-fflags', '+bitexact', '-flags:a', '+bitexact', '-f', 'webm', outFile],
  { input: Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength) });
  if (r.status !== 0) throw new Error(`ffmpeg failed for ${outFile}: ${r.stderr?.toString()}`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : undefined;
  const force = args.includes('--force');
  const steps = readTourSteps(readFileSync(SCRIPT_FILE, 'utf8')).filter((s) => s.narrator === 'kokoro' && s.narration.trim());
  if (only && !steps.some((s) => s.id === only)) throw new Error(`--only ${only}: no Kokoro step with that id`);
  const old = loadManifest();

  if (args.includes('--check')) {
    const bad = steps.filter((s) => {
      const e = old?.steps[s.id];
      return !e || e.text !== s.narration || e.file !== clipName(applySpokenForms(s.narration)) || !existsSync(path.join(OUT_DIR, e.file));
    });
    for (const s of bad) console.error(`[ERROR] stale or missing narration clip: ${s.id}`);
    console.log(bad.length ? `[ERROR] ${bad.length} of ${steps.length} Kokoro steps need a re-render: nice -n 19 npx tsx tools/render-tour-narration.ts` : `[OK] ${steps.length} Kokoro narration clips match tourScript.ts`);
    process.exit(bad.length ? 1 : 0);
  }

  mkdirSync(OUT_DIR, { recursive: true });
  const { env } = await import('@huggingface/transformers');
  env.localModelPath = MODEL_CACHE;
  env.allowRemoteModels = false; // model files are fetched by hand, never by the script
  const { KokoroTTS } = await import('kokoro-js');
  let tts: Awaited<ReturnType<typeof KokoroTTS.from_pretrained>> | null = null;

  const manifest: Manifest = { model: `${MODEL_ID}/${MODEL_FILE}`, dtype: DTYPE, voice: VOICE, speed: SPEED, steps: {} };
  let rendered = 0;
  let audioSec = 0;
  const t0 = Date.now();
  for (const s of steps) {
    const file = clipName(applySpokenForms(s.narration));
    const prev = old?.steps[s.id];
    const redo = force || only === s.id;
    if (!redo && existsSync(path.join(OUT_DIR, file)) && prev?.file === file) { manifest.steps[s.id] = prev; continue; }
    if (only && !redo) { if (prev) manifest.steps[s.id] = prev; continue; }
    tts ??= await KokoroTTS.from_pretrained(MODEL_ID, { dtype: DTYPE, device: 'cpu' });
    const audio = await tts.generate(applySpokenForms(s.narration), { voice: VOICE, speed: SPEED });
    if (audio.sampling_rate !== SAMPLE_RATE) throw new Error(`unexpected sample rate ${audio.sampling_rate}`);
    encodeWebm(audio.audio, path.join(OUT_DIR, file));
    const durationSec = Math.round((audio.audio.length / SAMPLE_RATE) * 1000) / 1000;
    manifest.steps[s.id] = { file, text: s.narration, durationSec };
    rendered++;
    audioSec += durationSec;
    console.log(`[OK] ${s.id} ${durationSec}s`);
  }
  writeFileSync(MANIFEST_FILE, JSON.stringify(manifest, null, 2) + '\n');

  const used = new Set(Object.values(manifest.steps).map((e) => e.file));
  const orphans = readdirSync(OUT_DIR).filter((f) => f.endsWith('.webm') && !used.has(f));
  if (orphans.length && args.includes('--prune')) for (const f of orphans) unlinkSync(path.join(OUT_DIR, f));
  else if (orphans.length) console.log(`[INFO] ${orphans.length} unreferenced clips (delete with --prune): ${orphans.join(' ')}`);
  console.log(`[OK] rendered ${rendered} of ${steps.length} Kokoro steps, ${audioSec.toFixed(1)}s audio in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err: unknown) => { console.error('[ERROR]', err instanceof Error ? err.message : err); process.exit(1); });
}
