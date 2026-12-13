// Headless check, .sid -> Commodore 64 program (src/lib/export/c64/psidPrg.ts): every PSID/RSID under public/data/songs/sid is wrapped
// at its start subtune, run in VICE x64sc (-warp, -limitcycles, -sounddev dump logs each SID write with its cycle delta), and the SID
// write stream is binned into ticks at the rate the wrapper drives play. Pass = after the first write, at least 95 % of ticks in
// SECONDS of the wrapper's rate hold a SID write (CIA tunes faster than that fill every tick), the play calls (write bursts after a quiet gap of a quarter tick) are steady (95 % of intervals within 5 %
// of the median) at 50 / 60 Hz for a VBI tune or at the period a CIA tune's own init writes, and the voices' gate bits switch on at least once (the tune makes sound, not just register setup).
// VU meters (the player's SID stores patched to also write a shadow, src/lib/export/c64/c64Prg.ts sidStoreSites): VICE tracepoints on three rows (bottom, middle, top) of each bar log every character the meter code stores; metersMove = a bar
// cell changes during playback (meterChanges per voice). Fidelity: the same tune built without meters (player unpatched) runs too; regsMatch =
// share of play calls (write bursts) whose $D400-$D418 state equals the reference's (best offset of up to 2 calls), refGateOns = the reference's gate-on count.
// Pass also needs metersMove and gateOns equal to refGateOns per voice (every gate-on edge reaches the chip) and writesMatch 1 (every SID write, value and order, equal to the unpatched build); regsMatch (end state per write burst) is a
// diagnostic: a 200 Hz player whose writes spread over a call splits into different bursts when each store takes 16 cycles longer.
// A file psidToC64Prg refuses is recorded with its reason. Results: test-data/c64-sid-prg-check.json (resumable; --only <name>, --failed).
// Usage: nice -n 19 npx tsx --tsconfig tsconfig.app.json tools/c64-sid-prg-check.ts [--only <name>] [--failed] [--seconds N]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { psidToC64Prg } from '../src/lib/export/c64/psidPrg';
import { C64_BARS, c64CpuClock } from '../src/lib/export/c64/c64Prg';

const ROOT = path.resolve(import.meta.dirname, '..');
const SONGS = path.join(ROOT, 'public/data/songs/sid');
const RESULTS = path.join(ROOT, 'test-data/c64-sid-prg-check.json');
const VICE = process.env.X64SC ?? '/opt/homebrew/bin/x64sc';
const args = process.argv.slice(2);
const opt = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const only = opt('--only'), failedOnly = args.includes('--failed'), SECONDS = Number(opt('--seconds') ?? 10);

interface Verdict { file: string; pass: boolean; cia?: boolean; refused?: string; hz?: number; ticks?: number; ticksWithWrites?: number; measuredHz?: number; gateOns?: number; refGateOns?: number; regsMatch?: number; writesMatch?: number; voiceGateOns?: number[]; meterChanges?: number[]; metersMove?: boolean; meterFallback?: boolean; steady?: boolean; refMeasuredHz?: number; prgBytes?: number }
const results: Record<string, Verdict> = existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS, 'utf8')) : {};

interface Run { seq: string[]; first: number; hit: Set<number>; gaps: number[]; gateOns: number[]; states: string[]; meterChanges: number[]; meterStores: number }

/** Runs a .prg in VICE: SID writes binned per tick, end state per write burst, and (meters) the bar cells the meter code stores. */
function run(prgBytes: Uint8Array, ntsc: boolean, hz: number, meters: boolean): Run {
  const dir = mkdtempSync(path.join(tmpdir(), 'c64sid-'));
  const prg = path.join(dir, 'song.prg'), dump = path.join(dir, 'sid.dump'), mon = path.join(dir, 'mon.txt'), log = path.join(dir, 'mon.log');
  writeFileSync(prg, prgBytes);
  const cell = (v: number, row: number): number => 0x0400 + (C64_BARS.bottom - row) * 40 + C64_BARS.x + v * 4;
  writeFileSync(mon, [0, C64_BARS.rows >> 1, C64_BARS.rows - 1].flatMap((row) => [0, 1, 2].map((v) => `tr store $${cell(v, row).toString(16)}\n`)).join(''));
  const cpu = c64CpuClock(ntsc);
  try {
    execFileSync(VICE, ['-default', ntsc ? '-ntsc' : '-pal', '-console', '-silent', '-warp', '-sounddev', 'dump', '-soundarg', dump,
      ...(meters ? ['-moncommands', mon, '-monlog', '-monlogname', log] : []),
      '-autostartprgmode', '1', '+autostart-delay-random', '-limitcycles', String(Math.round((SECONDS + 8) * cpu)), '-autostart', prg],
    { stdio: 'ignore', timeout: 180000, cwd: dir });
  } catch { /* -limitcycles ends VICE with exit 1 */ }
  const tick = cpu / hz, hit = new Set<number>(), gaps: number[] = [], gateOns = [0, 0, 0], states: string[] = [], seq: string[] = [];
  let cyc = 0, first = -1, last = -1e9, lastBurst = -1;
  const ctrl = [0, 0, 0], regs = new Array<number>(25).fill(0);
  for (const line of existsSync(dump) ? readFileSync(dump, 'utf8').split('\n') : []) {
    const [d, reg, val] = line.trim().split(/\s+/).map(Number);
    if (!Number.isFinite(val)) continue;
    cyc += d;
    if (reg > 24 || cyc < cpu) continue; // the machine reset writes the SID once at cycle 0; boot takes ~3 s
    if (first < 0) first = cyc;
    const t = Math.floor((cyc - first) / tick);
    if (t >= SECONDS * hz) break;
    hit.add(t);
    if (cyc - last > tick / 4) { if (lastBurst >= 0) { gaps.push(cyc - lastBurst); states.push(regs.join(',')); } lastBurst = cyc; } // a play call: writes after a quiet gap
    last = cyc;
    regs[reg] = val; seq.push(`${reg}:${val}`);
    if (reg === 4 || reg === 11 || reg === 18) { const vo = (reg - 4) / 7; if ((val & 1) && !(ctrl[vo] & 1)) gateOns[vo]++; ctrl[vo] = val; }
  }
  // Meter cells: per voice, value changes of a traced cell; only the meter draw stores with STA abs,X (X = 4 * voice).
  const meterChanges = [0, 0, 0], prev = new Map<string, string>();
  let meterStores = 0;
  const lines = meters && existsSync(log) ? readFileSync(log, 'utf8').split('\n') : [];
  for (let i = 0; i + 1 < lines.length; i++) {
    const m = /Trace store ([0-9a-f]{4})/i.exec(lines[i]);
    const a = m && /STA \$[0-9A-F]{4},X .*A:([0-9A-F]{2}) X:([0-9A-F]{2})/.exec(lines[i + 1]);
    if (!m || !a) continue;
    const v = parseInt(a[2], 16) >> 2;
    if (v > 2) continue;
    meterStores++;
    if (prev.has(m[1]) && prev.get(m[1]) !== a[1]) meterChanges[v]++;
    prev.set(m[1], a[1]);
  }
  rmSync(dir, { recursive: true, force: true });
  return { seq, first, hit, gaps, gateOns, states, meterChanges, meterStores };
}

for (const file of readdirSync(SONGS).filter((f) => /\.sid$/i.test(f)).sort()) {
  if (only && !file.includes(only)) continue;
  if (failedOnly && results[file]?.pass) continue;
  let v: Verdict;
  let r: ReturnType<typeof psidToC64Prg> | null = null;
  const sid = new Uint8Array(readFileSync(path.join(SONGS, file)));
  try { r = psidToC64Prg(sid); } catch (e) { v = { file, pass: false, refused: (e as Error).message }; }
  if (r) {
    const cpu = c64CpuClock(r.ntsc);
    const a = run(r.prg, r.ntsc, r.hz, true), ref = run(psidToC64Prg(sid, undefined, false).prg, r.ntsc, r.hz, false);
    const ticks = Math.floor(SECONDS * r.hz);
    const rate = (gaps: number[]): [number, boolean] => {
      const med = [...gaps].sort((x, y) => x - y)[gaps.length >> 1] ?? 0;
      return [med ? Math.round((cpu / med) * 100) / 100 : 0, gaps.filter((g) => Math.abs(g - med) <= 0.05 * med).length >= 0.95 * gaps.length];
    };
    const [measuredHz, steady] = rate(a.gaps), [refMeasuredHz] = rate(ref.gaps);
    // CIA tunes (speed flag 1) play at the period their init writes, so their rate is the measured one; VBI tunes at 50 / 60 Hz.
    const rateOk = steady && (r.cia || Math.abs(measuredHz - r.hz) <= 0.05 * r.hz);
    // Both builds write from inside play at the same point of the frame (stores 16 cycles apart); the offset search only guards boot jitter.
    const n = Math.min(a.states.length, ref.states.length) - 2;
    const same = Math.max(...[-2, -1, 0, 1, 2].map((o) => a.states.slice(2, n).filter((x, i) => x === ref.states[i + 2 + o]).length));
    const regsMatch = n > 2 ? Math.round((same / (n - 2)) * 1000) / 1000 : 0;
    // Every write, in order (the stubs add 16 cycles per store, so timing differs; content and order must not). The run's last
    // ~2 calls may be cut at different points: compare the shorter sequence minus 100 writes.
    const m = Math.min(a.seq.length, ref.seq.length) - 100;
    const writesMatch = m > 0 ? Math.round((a.seq.slice(0, m).filter((x, i) => x === ref.seq[i]).length / m) * 1000) / 1000 : 0;
    const gateOns = a.gateOns.reduce((x, y) => x + y, 0), refGateOns = ref.gateOns.reduce((x, y) => x + y, 0);
    const meterFallback = a.meterStores === 0, metersMove = a.meterChanges.some((c) => c > 0);
    v = { file, cia: r.cia, hz: Math.round(r.hz * 100) / 100, ticks, ticksWithWrites: a.hit.size, measuredHz, refMeasuredHz, steady, gateOns, refGateOns, regsMatch, writesMatch,
      voiceGateOns: a.gateOns, meterChanges: a.meterChanges, metersMove, meterFallback, prgBytes: r.prg.length,
      pass: a.first >= 0 && rateOk && gateOns > 0 && metersMove && a.gateOns.join() === ref.gateOns.join() && writesMatch === 1 };
  }
  results[file] = v!;
  writeFileSync(RESULTS, JSON.stringify(results, null, 2));
  console.log(`${v!.pass ? '[OK]  ' : '[FAIL]'} ${file} ${v!.refused ?? `${v!.ticksWithWrites}/${v!.ticks} ticks @ ${v!.hz} Hz ${v!.cia ? 'CIA' : 'VBI'} (measured ${v!.measuredHz} Hz), ${v!.gateOns}/${v!.refGateOns} gate-ons, regs ${v!.regsMatch}, writes ${v!.writesMatch}, meter changes ${v!.meterFallback ? 'none (meter code never drew)' : v!.meterChanges!.join('/')}${v!.steady === false ? `, unsteady (reference ${v!.refMeasuredHz} Hz)` : ''}`}`);
}
