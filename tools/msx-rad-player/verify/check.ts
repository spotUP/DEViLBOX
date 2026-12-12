// Corpus per-tick check for the MSX RAD ROM: every .rad under public/data/songs, packed with packMsxRad and run on
// msxharness (Z80, 50 Hz frames) against the vendored RADPlayer compiled natively (tools/dos-rad-player/verify/ref.cpp).
// Resumable: verdicts keyed by file path + content hash in test-data/msx-rad-check.json; --failed re-runs failures,
// --only <substring> runs matching files.
// Verdict: the OPL register state at the end of every tick equals the reference (the player skips writes that repeat
// the shadow value, so the write sequence is shorter); --sequence demands the exact write sequence instead. Needs public/msx/radplay.bin (tools/msx-rad-player/build.sh), clang, sed.
import { execFileSync, execSync } from 'child_process';
import { createHash } from 'crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { packMsxRad } from '../../../src/lib/export/msx/msxRadExport';

const root = resolve(import.meta.dirname, '../../..');
const TICKS = 3000;
const out = process.env.OUT_DIR ?? join(process.env.TMPDIR ?? '/tmp', 'msx-rad-verify');
const jsonPath = join(root, 'test-data/msx-rad-check.json');
const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : undefined;
const failedOnly = args.includes('--failed');
const sequence = args.includes('--sequence');

// Register file (bank 0 at 000h, bank 1 at 100h) at the end of each tick 0..TICKS, from a "tick reg val" log.
const tickStates = (log: string): string[] => {
  const regs = Buffer.alloc(0x200), states: string[] = [];
  for (const line of log.split('\n')) {
    if (!line) continue;
    const [t, r, v] = line.split(' ');
    while (states.length < +t) states.push(regs.toString('hex'));
    regs[parseInt(r, 16)] = parseInt(v, 16);
  }
  while (states.length <= TICKS) states.push(regs.toString('hex'));
  return states;
};

interface Verdict { hash: string; verdict: 'pass' | 'fail' | 'too-large'; version?: string; writes?: number; firstDiffLine?: number; firstDiffTick?: number;
  worstUpdateT?: number; worstFrameT?: number; framesOverBudget?: number; lateTicks?: number; maxDriftFrames?: number; error?: string }
const db: Record<string, Verdict> = existsSync(jsonPath) ? JSON.parse(readFileSync(jsonPath, 'utf8')) : {};

mkdirSync(out, { recursive: true });
const core = join(root, 'wasm/chip-players/adplug-wasm/adplug-adplug-2.4/src/rad2.cpp');
execSync(`sed -n '/^#ifndef RAD_DETECT_REPEATS/,/^static void writeOPL/p' "${core}" | sed '$d' > "${out}/rad2core.inc"`);
execFileSync('nice', ['-n', '19', 'clang++', '-O1', '-std=c++11', '-w', `-I${out}`, join(root, 'tools/dos-rad-player/verify/ref.cpp'), '-o', `${out}/ref`]);
execFileSync('nice', ['-n', '19', 'clang', '-O2', '-w', `-I${join(root, 'third-party/aylet-0.5')}`,
  join(root, 'tools/msx-rad-player/verify/msxharness.c'), '-o', `${out}/msxharness`]);
const driver = readFileSync(join(root, 'public/msx/radplay.bin'));

const walk = (d: string): string[] => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  return statSync(p).isDirectory() ? walk(p) : /\.rad$/i.test(n) ? [p] : [];
});
for (const file of walk(join(root, 'public/data/songs')).sort()) {
  const key = file.slice(root.length + 1);
  if (only && !key.includes(only)) continue;
  const rad = readFileSync(file);
  const hash = createHash('sha1').update(rad).update(driver).update(sequence ? 'seq' : 'state').digest('hex').slice(0, 16);
  const prev = db[key];
  if (prev?.hash === hash && !(failedOnly && prev.verdict === 'fail')) continue;
  const v: Verdict = { hash, verdict: 'fail', version: rad[0x10] === 0x21 ? 'v2' : 'v1' };
  try {
    writeFileSync(`${out}/t.rom`, packMsxRad(driver, rad, { title: 'T', author: 'TEST' }));
    const ref = execSync(`"${out}/ref" "${file}" ${TICKS} | awk '$1<=${TICKS}'`, { maxBuffer: 1 << 28 }).toString();
    const msx = execSync(`"${out}/msxharness" "${out}/t.rom" ${TICKS} 50 2>"${out}/t.err"`, { maxBuffer: 1 << 28 }).toString();
    const timing = readFileSync(`${out}/t.err`, 'utf8').match(/worst Update (\d+) T, worst frame of ticks (\d+) T, frames over budget (\d+), late ticks (\d+), max drift (\d+) frames/);
    if (timing) [v.worstUpdateT, v.worstFrameT, v.framesOverBudget, v.lateTicks, v.maxDriftFrames] = timing.slice(1).map(Number);
    v.writes = ref.split('\n').length - 1;
    if (sequence) {
      if (ref === msx) v.verdict = 'pass';
      else { const a = ref.split('\n'), b = msx.split('\n'); v.firstDiffLine = a.findIndex((l, i) => l !== b[i]) + 1; }
    } else {
      const a = tickStates(ref), b = tickStates(msx), bad = a.findIndex((st, i) => st !== b[i]);
      if (bad < 0) v.verdict = 'pass';
      else v.firstDiffTick = bad;
    }
  } catch (e) {
    const msg = (e as Error).message;
    if (msg.includes('too large')) v.verdict = 'too-large';
    v.error = msg.slice(0, 200);
  }
  db[key] = v;
  writeFileSync(jsonPath, JSON.stringify(db, null, 1) + '\n');
  console.log(`[${v.verdict.toUpperCase()}] ${key} ${v.worstUpdateT ?? ''} late ${v.lateTicks ?? ''} drift ${v.maxDriftFrames ?? ''}`);
}
const all = Object.values(db);
console.log(`pass ${all.filter((v) => v.verdict === 'pass').length}, fail ${all.filter((v) => v.verdict === 'fail').length}, too-large ${all.filter((v) => v.verdict === 'too-large').length}`);
const drift = all.filter((v) => v.maxDriftFrames !== undefined).sort((x, y) => y.maxDriftFrames! - x.maxDriftFrames!)[0];
const late = all.filter((v) => v.lateTicks !== undefined).sort((x, y) => y.lateTicks! - x.lateTicks!)[0];
const name = (v?: Verdict) => Object.keys(db).find((k) => db[k] === v);
console.log(`worst drift ${drift?.maxDriftFrames} frames (${name(drift)}), most late ticks ${late?.lateTicks} of ${TICKS} (${name(late)})`);
