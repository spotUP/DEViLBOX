/**
 * vibe-build-firmwares.ts - build VIBE SDK firmwares from source into public/vibe/fw/<id>/ (plan
 * thoughts/shared/plans/2026-12-17-vibe-host.md section 3). Pins: tools/vibe/firmwares.json. SDK: vibe-wasm/sdk
 * (vendored, Apache-2.0). Toolchain: vibe-wasm/TOOLCHAIN.md (emscripten's clang + wasm-ld in place of zig).
 *
 *   npx tsx tools/vibe-build-firmwares.ts [--only <id>] [--failed] [--force]
 *
 * Per firmware: fetch the pinned commit, compile, link, the SDK's vibe-check, a smoke test (init 48 kHz, note 60,
 * one second, non-silent, parameter dump, frame hash), then write firmware.wasm, firmware.json, params.json,
 * LICENSE and LICENSE-INFO.txt. One row a firmware in test-data/vibe-build.json, written as each finishes; a row
 * that finished with the same commit is skipped.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { VibeCore, VIBE_RATE } from '../public/vibe/vibeCore.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const SDK = path.join(ROOT, 'vibe-wasm/sdk');
const CACHE = path.join(ROOT, 'tools/.cache/vibe');
const RESULTS = path.join(ROOT, 'test-data/vibe-build.json');
const LLVM = process.env.VIBE_LLVM_BIN ?? '/opt/homebrew/opt/emscripten/libexec/llvm/bin';

interface Pin { id: string; name: string; author: string; licence: string; repo: string; commit: string; srcDir: string; upstream?: string; note?: string }
interface Row { id: string; commit: string; licence: string; step: string; ok: boolean; error?: string; wasmBytes?: number; params?: number; nonSilent?: boolean; peak?: number; frameHash?: string; at: string }

const pins: Pin[] = JSON.parse(readFileSync(path.join(ROOT, 'tools/vibe/firmwares.json'), 'utf8')).firmwares;
const rows: Record<string, Row> = existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS, 'utf8')) : {};
const arg = (k: string) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : undefined; };
const only = arg('--only'), failed = process.argv.includes('--failed'), force = process.argv.includes('--force');
const run = (cmd: string, args: string[], cwd?: string) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 }).toString();

/** the pinned source tree, from a bare-ish clone in the cache (git archive: no checkout) */
function fetchSource(p: Pin): string {
  const repoDir = path.join(CACHE, 'repos', p.repo.replace(/^https:\/\/github\.com\//, '').replace('/', '__'));
  if (!existsSync(repoDir)) run('git', ['clone', '--quiet', '--no-checkout', p.repo, repoDir]);
  try { run('git', ['-C', repoDir, 'cat-file', '-e', `${p.commit}^{commit}`]); } catch { run('git', ['-C', repoDir, 'fetch', '--quiet', 'origin', p.commit]); }
  const src = path.join(CACHE, 'src', p.id);
  rmSync(src, { recursive: true, force: true });
  mkdirSync(src, { recursive: true });
  const tar = path.join(CACHE, `${p.id}.tar`);
  run('git', ['-C', repoDir, 'archive', '--output', tar, p.commit, p.srcDir]);
  run('tar', ['-xf', tar, '-C', src]);
  rmSync(tar);
  return path.join(src, p.srcDir);
}

function build(p: Pin, src: string): string {
  const out = path.join(CACHE, 'build', p.id);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const cflags = ['--target=wasm32-unknown-unknown', '-O2', '-ffast-math', '-fno-builtin-memset', '-matomics', '-mbulk-memory', '-nostdlib',
    `-I${SDK}/sdk/include`, `-I${SDK}/sdk/src`, '-Wall', '-Wno-unused-function'];
  const sources = [...readdirSync(src).filter(f => f.endsWith('.c')).map(f => path.join(src, f)), `${SDK}/sdk/src/vibe_sdk.c`, `${SDK}/sdk/src/vibe_font.c`];
  const objs = sources.map(s => {
    const o = path.join(out, `${path.basename(s, '.c')}.o`);
    run(path.join(LLVM, 'clang'), [...cflags, '-c', s, '-o', o], src);
    return o;
  });
  const wasm = path.join(out, 'firmware.wasm');
  run(path.join(LLVM, 'wasm-ld'), ['--no-entry', '--export-dynamic', '--export=__heap_base', '--export=__data_end', '--shared-memory',
    '--max-memory=67108864', '-z', 'stack-size=262144', ...objs, '-o', wasm]);
  return wasm;
}

async function smoke(wasm: string) {
  const core = await VibeCore.create(readFileSync(wasm));
  const params = core.params();
  const l = new Float32Array(VIBE_RATE), r = new Float32Array(VIBE_RATE);
  core.render(l, r, 4800);            // settle
  core.noteOn(60, 100);
  core.render(l, r, VIBE_RATE);
  core.noteOff(60);
  let peak = 0;
  for (let i = 0; i < l.length; i++) peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
  const frameHash = createHash('sha1').update(Buffer.from(core.screen().buffer)).digest('hex').slice(0, 12);
  return { params, peak, nonSilent: peak > 1e-3, frameHash, labels: core.labels() };
}

function licenceInfo(p: Pin) {
  return [
    `${p.name} by ${p.author}, licence ${p.licence}.`,
    `Built from ${p.repo}/tree/${p.commit}/${p.srcDir}`,
    p.upstream ? `Upstream project: ${p.upstream}` : '',
    p.note ?? '',
    'Linked with the VIBE FM SDK (Apache-2.0, vibe-wasm/sdk: sdk/src/vibe_sdk.c, sdk/src/vibe_font.c; fonts SIL OFL 1.1).',
    'Build: tools/vibe-build-firmwares.ts, toolchain vibe-wasm/TOOLCHAIN.md. The full licence text is in LICENSE next to this file.',
    '',
  ].filter((s, i, a) => s !== '' || i === a.length - 1).join('\n');
}

async function one(p: Pin) {
  const row: Row = { id: p.id, commit: p.commit, licence: p.licence, step: 'fetch', ok: false, at: new Date().toISOString() };
  const save = () => { rows[p.id] = row; mkdirSync(path.dirname(RESULTS), { recursive: true }); writeFileSync(RESULTS, JSON.stringify(rows, null, 2) + '\n'); };
  try {
    const src = fetchSource(p);
    row.step = 'build'; const wasm = build(p, src);
    row.wasmBytes = readFileSync(wasm).length;
    row.step = 'check';
    try { run('node', [path.join(SDK, 'tools/vibe-check.mjs'), wasm, '--manifest', path.join(src, 'firmware.json'), '--seconds', '5']); }
    catch (e) { const err = e as { stdout?: Buffer }; throw new Error(`vibe-check failed:\n${(err.stdout?.toString() ?? '').split('\n').filter(s => /FAIL|ERROR/i.test(s)).join('\n')}`); }
    row.step = 'smoke'; const s = await smoke(wasm);
    row.params = s.params.length; row.peak = s.peak; row.nonSilent = s.nonSilent; row.frameHash = s.frameHash;
    if (!s.nonSilent) throw new Error(`silent: peak ${s.peak}`);
    row.step = 'install';
    const dst = path.join(ROOT, 'public/vibe/fw', p.id);
    mkdirSync(dst, { recursive: true });
    copyFileSync(wasm, path.join(dst, 'firmware.wasm'));
    const manifest = JSON.parse(readFileSync(path.join(src, 'firmware.json'), 'utf8'));
    writeFileSync(path.join(dst, 'firmware.json'), JSON.stringify({ ...manifest, id: p.id, commit: p.commit, repo: p.repo, srcDir: p.srcDir }, null, 2) + '\n');
    writeFileSync(path.join(dst, 'params.json'), JSON.stringify(s.params, null, 1) + '\n');
    copyFileSync(path.join(src, 'LICENSE'), path.join(dst, 'LICENSE'));
    writeFileSync(path.join(dst, 'LICENSE-INFO.txt'), licenceInfo(p));
    row.step = 'done'; row.ok = true;
  } catch (e) {
    row.error = (e instanceof Error ? e.message : String(e)).slice(0, 2000);
  }
  row.at = new Date().toISOString();
  save();
  console.log(`[${row.ok ? 'OK' : 'ERROR'}] ${p.id} ${row.step}${row.error ? `: ${row.error.split('\n')[0]}` : ` params=${row.params} peak=${row.peak?.toFixed(3)} bytes=${row.wasmBytes}`}`);
  return row.ok;
}

let bad = 0;
for (const p of pins) {
  if (only && p.id !== only) continue;
  const prev = rows[p.id];
  if (!force && prev?.ok && prev.commit === p.commit) { console.log(`[OK] ${p.id} (done at ${prev.at})`); continue; }
  if (failed && (!prev || prev.ok)) continue;
  if (!(await one(p))) bad++;
}
process.exit(bad ? 1 : 0);
