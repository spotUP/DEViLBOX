/**
 * Golden SID register-write logs from JSIDPlay2 (public/deepsid/jsidplay2-004.wasm,
 * the TeaVM WasmGC build DeepSID ships), run headless in node.
 *
 * Our own trace (gtultra-wasm/src/sidtosng.c) runs a 6502 core that is not cycle-exact;
 * JSIDPlay2 emulates the whole C64 (CPU, CIA, VIC, PSID driver), so its writes are the
 * reference every SID score measures against (mega plan P1, decision D3).
 *
 * Per song and subtune: test-data/sid-golden/<song>-<sub>.json, see SidGoldenLog in
 * src/lib/import/formats/sidGolden.ts. Writes that store the value a register
 * already holds are dropped (SID registers are latches: no state change); the rest
 * are kept with their frame (one play call: a video frame, or the CIA period of a
 * CIA-timed tune, like our trace), so in-frame gate toggles stay visible.
 *
 * Usage: nice -n 19 npx tsx tools/sid-golden.ts [--only <name substring>]
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { gzipSync } from 'node:zlib';
import vm from 'node:vm';
import { sidGoldenLoop, type SidGoldenLog } from '../src/lib/import/formats/sidGolden';

const ROOT = join(import.meta.dirname, '..');
const DEEPSID = join(ROOT, 'public/deepsid');
const OUT = join(ROOT, 'test-data/sid-golden');
/** Frames kept per song: the 3000 the score tests compare. */
const FRAMES = 3000;

/** Songs: the score corpus (default subtune), every Commando song the Hubbard test plays, the GT1/GT2 decoder fixtures. */
function songList(): Array<{ path: string; sub: number }> {
  const corpus = 'public/data/songs/sid';
  const fx = 'src/lib/song/__tests__/fixtures';
  const list = readdirSync(join(ROOT, corpus)).filter((f) => f.endsWith('.sid')).sort().map((f) => ({ path: `${corpus}/${f}`, sub: 0 }));
  for (const sub of [1, 2]) list.push({ path: `${corpus}/hubbard-commando.sid`, sub });
  for (const f of readdirSync(join(ROOT, fx)).filter((f) => f.endsWith('.sid')).sort()) list.push({ path: `${fx}/${f}`, sub: 0 });
  return list;
}

interface TeaVMExports {
  main(args: string[]): void;
  js2open(contents: Uint8Array, name: string, startSong: number, nthFrame: number, sidWrites: boolean,
    cart: null, cartName: null, command: null, songLength: number, sfx: boolean, sfxType: number): void;
  js2clock(): void;
}
type TeaVMGlobal = { wasmGC: { load(path: string, opts: { installImports(o: unknown): void }): Promise<{ exports: TeaVMExports }> } };

let writes: number[] = [];
const g = globalThis as Record<string, unknown>;
// The wasm calls these worker globals (jsidplay2-004.wasm_gc-worker.js); only SID writes are kept.
g.processSidWrite = (absTime: number, _rel: number, addr: number, value: number) => { writes.push(absTime, addr, value); };
for (const n of ['processSamples', 'processPixels', 'processOsc', 'processPrinter', 'whatsSid', 'timerEnd']) g[n] = () => {};

async function loadJSIDPlay2(): Promise<TeaVMExports> {
  vm.runInThisContext(readFileSync(join(DEEPSID, 'jsidplay2-004.wasm_gc-runtime.js'), 'utf8'),
    { importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER });
  const t = await (g.TeaVM as TeaVMGlobal).wasmGC.load(join(DEEPSID, 'jsidplay2-004.wasm'), { installImports() {} });
  t.exports.main([]);
  return t.exports;
}

function chipBasesOf(sid: Uint8Array): number[] {
  const bases = [0xd400];
  const version = (sid[4] << 8) | sid[5];
  if (version >= 3 && sid[0x7a]) bases.push(0xd000 + sid[0x7a] * 16);
  if (version >= 4 && sid[0x7b]) bases.push(0xd000 + sid[0x7b] * 16);
  return bases;
}

/** PSID flags bits 2-3: 2 = NTSC. */
const isNtsc = (sid: Uint8Array): boolean => ((sid[0x77] >> 2) & 3) === 2;

/**
 * Frame boundary phase: the cycle (mod one frame) inside the widest stretch without
 * writes, so each video frame holds whole play calls. Init writes are skipped.
 */
function framePhase(times: number[], period: number): number {
  const mods = times.map((t) => t % period).sort((a, b) => a - b);
  let bestGap = -1, phase = 0;
  for (let i = 0; i < mods.length; i++) {
    const next = i + 1 < mods.length ? mods[i + 1] : mods[0] + period;
    if (next - mods[i] > bestGap) { bestGap = next - mods[i]; phase = (mods[i] + (next - mods[i]) / 2) % period; }
  }
  return Math.round(phase);
}

/**
 * Cycles between play calls: our trace's frame is one play call, and CIA-timed tunes call
 * play at their own rate (DMC4 / JCH 2x, Wizball tune 4 4x), not once per video frame.
 * Bursts start after > 1500 write-free cycles. The mean of the gaps near the median: gaps
 * telescope, so start-time jitter cancels (the median alone is off by tens of cycles, which
 * over 3000 frames drifts a whole frame); gaps across a call that wrote nothing are left out.
 */
function playPeriod(times: number[]): number | null {
  const starts = times.filter((t, i) => i === 0 || t - times[i - 1] > 1500);
  const gaps = starts.slice(1).map((t, i) => t - starts[i]);
  if (gaps.length < 10) return null; // silent tune (a jingle that ended): keep the video frame
  const median = [...gaps].sort((a, b) => a - b)[gaps.length >> 1];
  const near = gaps.filter((g) => Math.abs(g - median) < median / 4);
  return Math.round(near.reduce((a, b) => a + b, 0) / near.length);
}

/** PSID speed bit of the song: 0 = play on the video IRQ, 1 = CIA timer (any rate). RSID always reads as CIA (its own IRQ setup). */
function ciaTimed(sid: Uint8Array, sub: number): boolean {
  if (sid[0] === 0x52) return true;
  const speed = ((sid[0x12] << 24) | (sid[0x13] << 16) | (sid[0x14] << 8) | sid[0x15]) >>> 0;
  return ((speed >>> Math.min(sub, 31)) & 1) === 1;
}

function goldenOf(js: TeaVMExports, path: string, sub: number): SidGoldenLog {
  const sid = new Uint8Array(readFileSync(join(ROOT, path)));
  const ntsc = isNtsc(sid);
  const video = ntsc ? 17095 : 19656; // cycles per video frame: 65*263, 63*312
  const clock = ntsc ? 1022727 : 985248;
  const bases = chipBasesOf(sid);
  writes = [];
  // startSong is 1-based in JSIDPlay2; 0 would take the header's start song, but our trace
  // (sidtosng.c) inits with A = sub, so sub 0 is song 1 there (Wizball starts at 4, Last Ninja at 3).
  js.js2open(sid, basename(path), sub + 1, 0, true, null, null, null, 0, false, 0);
  // The machine resets the SID (one write at cycle ~145), boots the C64 for ~110 frames
  // without a SID write, then the PSID driver calls init: frame 0 is the frame of the first
  // write after that boot gap, where our trace's frame 0 (the init call) sits too.
  // t0 = first write after the C64 boot gap (>20 frames silent); scan only new writes each clock.
  let scan = 3;
  let t0 = -1, bootClocks = 0;
  while (t0 < 0) {
    for (; scan < writes.length && t0 < 0; scan += 3) if (writes[scan] - writes[scan - 3] > 20 * video) t0 = writes[scan];
    if (t0 >= 0) break;
    if ((writes.length ? writes[writes.length - 3] : 0) > 400 * video || ++bootClocks > 2_000_000) throw new Error(`${path}: no boot gap within 400 frames`);
    js.js2clock();
  }
  // Write times only advance while the tune writes: a tune that falls silent (Commando sub 2
  // is a short jingle) would clock forever, so stop after 500 clocks with no write (a few seconds).
  const clockUntil = (end: number) => {
    for (let idle = 0, n = writes.length; writes[writes.length - 3] < end && idle < 500; ) {
      js.js2clock();
      idle = writes.length === n ? idle + 1 : 0;
      n = writes.length;
    }
  };
  // Two seconds of lead-in skipped for period and phase: init can run long (Galway init writes for frames).
  const steady = () => { const t: number[] = []; for (let i = 0; i < writes.length; i += 3) if (writes[i] - t0 > 100 * video) t.push(writes[i]); return t; };
  // VBI tunes are called every video frame even when a call writes nothing (GT tempo 2 at 25 Hz),
  // so only CIA-timed tunes get their period measured.
  const cia = ciaTimed(sid, sub);
  clockUntil(t0 + 200 * video);
  clockUntil(t0 + (FRAMES + 2) * ((cia && playPeriod(steady())) || video));
  const times = steady();
  const period = (cia && playPeriod(times)) || video;
  const phase = framePhase(times, period);
  // Frame 0 is the frame holding the first write after the driver's reset.
  const frameOf = (t: number) => Math.floor((t - phase) / period) - Math.floor((t0 - phase) / period);
  const regs = new Uint8Array(bases.length * 32).fill(0xff); // not 0: the first write of 0 must be kept
  const rec: number[] = [];
  for (let i = 0; i < writes.length; i += 3) {
    const chip = bases.indexOf(writes[i + 1] & ~0x1f);
    if (chip < 0) continue;
    const reg = chip * 32 + (writes[i + 1] & 0x1f), v = writes[i + 2], fr = frameOf(writes[i]);
    if (fr < 0) continue;
    if (fr >= FRAMES) break;
    if (regs[reg] === v) continue;
    regs[reg] = v;
    rec.push(fr, reg, v);
  }
  const bin = new Uint8Array(rec.length / 3 * 4);
  for (let i = 0, o = 0; i < rec.length; i += 3, o += 4) {
    bin[o] = rec[i] & 0xff; bin[o + 1] = rec[i] >> 8; bin[o + 2] = rec[i + 1]; bin[o + 3] = rec[i + 2];
  }
  const log: SidGoldenLog = {
    source: 'JSIDPlay2 jsidplay2-004.wasm (public/deepsid)', file: path, sub, ntsc, clock, frameCycles: period,
    chips: bases.length, chipBases: bases, frames: FRAMES, writeCount: rec.length / 3,
    loop: null, writes: Buffer.from(gzipSync(bin, { level: 9 })).toString('base64'),
  };
  log.loop = sidGoldenLoop(log);
  return log;
}

async function main(): Promise<void> {
  const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
  const js = await loadJSIDPlay2();
  mkdirSync(OUT, { recursive: true });
  for (const { path, sub } of songList()) {
    if (only && !path.includes(only)) continue;
    const t = Date.now();
    const log = goldenOf(js, path, sub);
    const out = join(OUT, `${basename(path, '.sid')}-${sub}.json`);
    writeFileSync(out, JSON.stringify(log, null, 1) + '\n');
    console.log(`[OK] ${out.slice(ROOT.length + 1)} period=${log.frameCycles} writes=${log.writeCount} loop=${JSON.stringify(log.loop)} ${Date.now() - t}ms`);
  }
}

await main();
