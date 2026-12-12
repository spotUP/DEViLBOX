// Headless check, .sid -> Commodore 64 program (src/lib/export/c64/psidPrg.ts): every PSID/RSID under public/data/songs/sid is wrapped
// at its start subtune, run in VICE x64sc (-warp, -limitcycles, -sounddev dump logs each SID write with its cycle delta), and the SID
// write stream is binned into ticks at the rate the wrapper drives play. Pass = after the first write, at least 95 % of ticks in
// SECONDS of the wrapper's rate hold a SID write (CIA tunes faster than that fill every tick), the play calls (write bursts after a quiet gap of a quarter tick) are steady (95 % of intervals within 5 %
// of the median) at 50 / 60 Hz for a VBI tune or at the period a CIA tune's own init writes, and the voices' gate bits switch on at least once (the tune makes sound, not just register setup).
// A file psidToC64Prg refuses is recorded with its reason. Results: test-data/c64-sid-prg-check.json (resumable; --only <name>, --failed).
// Usage: nice -n 19 npx tsx --tsconfig tsconfig.app.json tools/c64-sid-prg-check.ts [--only <name>] [--failed] [--seconds N]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { psidToC64Prg } from '../src/lib/export/c64/psidPrg';
import { c64CpuClock } from '../src/lib/export/c64/c64Prg';

const ROOT = path.resolve(import.meta.dirname, '..');
const SONGS = path.join(ROOT, 'public/data/songs/sid');
const RESULTS = path.join(ROOT, 'test-data/c64-sid-prg-check.json');
const VICE = process.env.X64SC ?? '/opt/homebrew/bin/x64sc';
const args = process.argv.slice(2);
const opt = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const only = opt('--only'), failedOnly = args.includes('--failed'), SECONDS = Number(opt('--seconds') ?? 10);

interface Verdict { file: string; pass: boolean; cia?: boolean; refused?: string; hz?: number; ticks?: number; ticksWithWrites?: number; measuredHz?: number; gateOns?: number; prgBytes?: number }
const results: Record<string, Verdict> = existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS, 'utf8')) : {};

for (const file of readdirSync(SONGS).filter((f) => /\.sid$/i.test(f)).sort()) {
  if (only && !file.includes(only)) continue;
  if (failedOnly && results[file]?.pass) continue;
  let v: Verdict;
  let r: ReturnType<typeof psidToC64Prg> | null = null;
  try { r = psidToC64Prg(new Uint8Array(readFileSync(path.join(SONGS, file)))); } catch (e) { v = { file, pass: false, refused: (e as Error).message }; }
  if (r) {
    const dir = mkdtempSync(path.join(tmpdir(), 'c64sid-'));
    const prg = path.join(dir, 'song.prg'), dump = path.join(dir, 'sid.dump');
    writeFileSync(prg, r.prg);
    const cpu = c64CpuClock(r.ntsc);
    try {
      execFileSync(VICE, ['-default', r.ntsc ? '-ntsc' : '-pal', '-console', '-silent', '-warp', '-sounddev', 'dump', '-soundarg', dump,
        '-autostartprgmode', '1', '+autostart-delay-random', '-limitcycles', String(Math.round((SECONDS + 8) * cpu)), '-autostart', prg],
      { stdio: 'ignore', timeout: 180000, cwd: dir });
    } catch { /* -limitcycles ends VICE with exit 1 */ }
    const tick = cpu / r.hz, hit = new Set<number>();
    let cyc = 0, first = -1, gateOns = 0, last = -1e9, lastBurst = -1;
    const gaps: number[] = [];
    const ctrl = [0, 0, 0];
    for (const line of existsSync(dump) ? readFileSync(dump, 'utf8').split('\n') : []) {
      const [d, reg, val] = line.trim().split(/\s+/).map(Number);
      if (!Number.isFinite(val)) continue;
      cyc += d;
      if (reg > 24 || cyc < cpu) continue; // the machine reset writes the SID once at cycle 0; boot takes ~3 s
      if (first < 0) first = cyc;
      const t = Math.floor((cyc - first) / tick);
      if (t >= SECONDS * r.hz) break;
      hit.add(t);
      if (cyc - last > tick / 4) { if (lastBurst >= 0) gaps.push(cyc - lastBurst); lastBurst = cyc; } // a play call: writes after a quiet gap
      last = cyc;
      if (reg === 4 || reg === 11 || reg === 18) { const vo = (reg - 4) / 7; if ((val & 1) && !(ctrl[vo] & 1)) gateOns++; ctrl[vo] = val; }
    }
    rmSync(dir, { recursive: true, force: true });
    const ticks = Math.floor(SECONDS * r.hz), med = [...gaps].sort((a, b) => a - b)[gaps.length >> 1] ?? 0;
    const measuredHz = med ? Math.round((cpu / med) * 100) / 100 : 0, steady = gaps.filter((g) => Math.abs(g - med) <= 0.05 * med).length >= 0.95 * gaps.length;
    // CIA tunes (speed flag 1) play at the period their init writes, so their rate is the measured one; VBI tunes at 50 / 60 Hz.
    const rateOk = steady && (r.cia || Math.abs(measuredHz - r.hz) <= 0.05 * r.hz);
    v = { file, cia: r.cia, hz: Math.round(r.hz * 100) / 100, ticks, ticksWithWrites: hit.size, measuredHz, gateOns, prgBytes: r.prg.length, pass: first >= 0 && rateOk && gateOns > 0 };
  }
  results[file] = v!;
  writeFileSync(RESULTS, JSON.stringify(results, null, 2));
  console.log(`${v!.pass ? '[OK]  ' : '[FAIL]'} ${file} ${v!.refused ?? `${v!.ticksWithWrites}/${v!.ticks} ticks @ ${v!.hz} Hz ${v!.cia ? "CIA" : "VBI"} (measured ${v!.measuredHz} Hz), ${v!.gateOns} gate-ons`}`);
}
