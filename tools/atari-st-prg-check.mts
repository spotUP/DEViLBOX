// Headless check, Atari ST .prg of an SNDH song (Export dialog tile): corpus SNDH -> packSndhPrg (the real exporter)
// -> Hatari (bundled EmuTOS, GEMDOS drive autostart, fast-forward, no sound) with the YM2149 write trace and a debugger
// breakpoint on the SNDH play entry. One Hatari at a time.
// Usage: nice -n 19 npx tsx --tsconfig tsconfig.app.json tools/atari-st-prg-check.mts [--quartet | --quartet-psg | --special-fx-st] [--only <path substring>] [--failed] [--verbose (change lists)]
// Results: test-data/atari-st-prg-check.json, --quartet: test-data/atari-st-quartet-prg-check.json (skips songs whose
// .prg hash has a recorded pass).
// --quartet-psg: every song of every corpus .sqt -> packQuartetPsgPrg (the song's own original driver on the SNDH runner)
// -> Hatari, results test-data/atari-st-quartet-psg-prg-check.json (key file#song). Pass = the SNDH pass minus (d).
// --special-fx-st: every song of every position-independent corpus .doda -> packSpecialFxStPrg (the replay ripped with
// the song on the SNDH runner) -> Hatari, results test-data/atari-st-special-fx-st-prg-check.json. Same verdict as
// --quartet-psg. Builds the exporter refuses are listed as [REFUSED], not run.
// --quartet: corpus Quartet ST .4v + bank -> packQuartetPrg (the real exporter, original player) -> Hatari. Pass = the
// player's Timer A digi writes YM volume registers (8-10) at sample rate (>= 2000 writes/s) with >= 8 distinct levels,
// still in the last 2 seconds, and no CPU halt. Proves the program boots and plays samples, not that it sounds right.
// Pass = (a) the runner calls play at the tagged rate (+-10%), (b) the driver writes changing tone periods or volumes,
// (c) YM writes still happen in the last 2 seconds and Hatari logged no CPU halt, (d) when psgplay (the in-app SNDH
// engine) gives a tone-period change list, at least one channel's Hatari change list matches its first 24 entries
// (>= 90%), Hatari sampled per play-call burst or on psgplay's sampling grid (twice the play rate), whichever matches better. Not every channel: timer effects (SID, sync-buzzer) rewrite tone registers between play calls, and the
// two emulators' timers interleave those writes differently.
// [N/A DMA-only]: an STE (FLAG e) song that plays at its rate but leaves the YM static (DMA sound only); not a fail.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { packSndhPrg, readSndhInfo } from '../src/lib/export/atari/sndhPrg';
import { packQuartetPsgPrg, QUARTET_PSG_RATE_HZ } from '../src/lib/export/atari/quartetPsgPrg';
import { findSpecialFxStEntries, packSpecialFxStPrg, SPECIAL_FX_ST_RATE_HZ } from '../src/lib/export/atari/specialFxStPrg';
import { quartetSongBases } from '../src/lib/import/formats/quartetPsgGrid';
import { packQuartetPrg, quartetPrgRefusal } from '../src/lib/export/atari/quartetPrg';
import { quartetStReplay } from '../src/lib/export/atari/quartetStReplay';
import { findQuartetSamples } from '../src/lib/import/formats/QuartetParser';
import { loadWebBundle } from '../src/test/wasm/webBundle';
import { dominantPeriods, tonePeriods } from './atariToneSampling';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const QUARTET = args.includes('--quartet');
const SFX = args.includes('--special-fx-st');
const PSG = args.includes('--quartet-psg') || SFX;
const SONGS = path.join(ROOT, SFX ? 'public/data/songs/special-fx-st' : PSG ? 'public/data/songs/quartet-psg' : QUARTET ? 'public/data/songs/quartet-st' : 'public/data/songs/sndh');
const RESULTS = path.join(ROOT, SFX ? 'test-data/atari-st-special-fx-st-prg-check.json' : PSG ? 'test-data/atari-st-quartet-psg-prg-check.json' : QUARTET ? 'test-data/atari-st-quartet-prg-check.json' : 'test-data/atari-st-prg-check.json');
const arg = (k: string): string | undefined => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const RUN_VBLS = 1500;
// Init time after the runner starts, before play calls are counted. Special FX ST: 25 (0.5 s), because the Wild Wheels
// jingles are one-shot and end before 6 s (with 300 their check saw 0 tone / 0 volume values; with 1, 40-105 tone values).
const SKIP_VBLS = SFX ? 25 : 300;
const ST_CLOCK = 8021247; // Hatari ST CPU clock (PAL frame 160256 cycles = 50.05 Hz); the 1/50 s grid drifts against Timer C with anything else
const PLAY_AT = 254 + 8; // runner length + SNDH play entry
const CHANGES = 24;
// Fine reads per sample, 25 us apart: each sample is the period a channel held most in its interval (see dominantPeriods).
// The reads must be finer than the fastest tone writes (modmate/sitkoyin: one every 190 us).
const subFor = (hz: number): number => Math.max(1, Math.round(1e6 / hz / 25));

interface Verdict { pass: boolean; na?: boolean; inputHash: string; rateHz: number; measuredHz: number; writes: number; toneValues: number; volValues: number; lateWrites: number; ref: string; note?: string }
interface Psgplay {
  _malloc(n: number): number; _free(p: number): void;
  _psgplay_wasm_load(p: number, n: number, track: number, sampleRate: number): number;
  _psgplay_wasm_step_frame(hz: number): number; _psgplay_wasm_get_regs(): number; _psgplay_wasm_free(): void;
}
const psg = await loadWebBundle<Psgplay>(path.join(ROOT, 'public/psgplay/Psgplay.js'), path.join(ROOT, 'public/psgplay/Psgplay.wasm'), 'createPsgplay');

/** Per channel, the tone periods (rows from tonePeriods) in the order they change (zeros and repeats dropped). */
const changeLists = (snaps: number[][]): number[][] => [0, 1, 2].map((c) => {
  const out: number[] = [];
  for (const r of snaps) { const p = r[c]; if (p && p !== out[out.length - 1]) out.push(p); }
  return out.slice(0, CHANGES + 4);
});

function psgplayLists(sndh: Uint8Array, track: number, frames: number, hz: number): number[][] {
  const m = psg.module;
  const p = m._malloc(sndh.length);
  psg.heap().set(sndh, p);
  const ok = m._psgplay_wasm_load(p, sndh.length, track, 0);
  m._free(p);
  if (ok !== 1) return [[], [], []];
  const snaps: number[][] = [];
  const sub = subFor(hz);
  for (let f = 0; f < frames * sub && m._psgplay_wasm_step_frame(hz * sub) === 1; f++) { const r = m._psgplay_wasm_get_regs(); snaps.push(tonePeriods(psg.heap().subarray(r, r + 16))); }
  m._psgplay_wasm_free();
  return changeLists(dominantPeriods(snaps, sub));
}

/** Share of a's first CHANGES entries equal to b's at the best shift (-3..3), or null when a is too short to judge. */
function matchShare(a: number[], b: number[]): number | null {
  if (a.length < 4) return null;
  const n = Math.min(CHANGES, a.length);
  let best = 0;
  for (let s = -3; s <= 3; s++) { let hit = 0; for (let i = 0; i < n; i++) if (a[i] === b[i + s]) hit++; best = Math.max(best, hit / n); }
  return best;
}

function hatari(prgPath: string, dir: string, machine: string[]): { out: string; trace: string } {
  const start = path.join(dir, 'start.ini'), play = path.join(dir, 'play.ini'), trace = path.join(dir, 'ym.log');
  // The runner's first long is "bra.w main" ($6000000e): TEXT of our program, not the desktop's.
  writeFileSync(start, `b pc = TEXT && (pc).l = $6000000e :trace :once :quiet :file ${play}\n`);
  writeFileSync(play, `e VBL\nb pc = "TEXT+${PLAY_AT}" && VBL > "VBL+${SKIP_VBLS}" :trace\n`);
  const r = spawnSync('perl', ['-e', 'alarm 120; exec @ARGV', 'nice', '-n', '19', 'hatari', '--confirm-quit', 'off', '--fast-forward', 'on', '--sound', 'off',
    '--trace', 'psg_write,video_vbl', '--trace-file', trace, '--run-vbls', String(RUN_VBLS), ...machine, '--parse', start, prgPath],
  { cwd: dir, env: { ...process.env, SDL_VIDEODRIVER: 'dummy', SDL_AUDIODRIVER: 'dummy' }, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
  const out = `${r.stdout}${r.stderr}`;
  return { out, trace: existsSync(trace) ? readFileSync(trace, 'utf8') : '' };
}

/** `reference`: psgplay's tone change lists for the same song, or null when no reference engine plays the format. */
/** `dma`: the song asks for an STE (SNDH FLAG e, DMA sound). */
function check(prg: Uint8Array, rateHz: number, reference: (frames: number, hz: number) => number[][] | null, machine: string[] = [], dma = false): Verdict {
  const inputHash = createHash('sha1').update(prg).digest('hex').slice(0, 12);
  const dir = mkdtempSync(path.join(tmpdir(), 'stprg-'));
  try {
    const prgPath = path.join(dir, 'SONG.PRG');
    writeFileSync(prgPath, prg);
    const { out, trace } = hatari(prgPath, dir, machine);
    const startVbl = Number(/#(\d+) \(dec\)/.exec(out)?.[1] ?? NaN);
    const hits = Math.max(0, ...[...out.matchAll(/matched (\d+) times/g)].map((m) => Number(m[1])));
    // YM writes stamped with the VBL number from the trace's own VBL lines.
    // Absolute cycle time = the VBL's CPU clock + the write's cycle in the frame.
    const writes: { t: number; at: number; reg: number; val: number }[] = [];
    let frame = 0, frameLen = 0, base = 0;
    for (const m of trace.matchAll(/^(?:VBL (\d+) |VBL=\d+ clock=(\d+)|ym write data reg=0x([0-9a-f]+) val=0x([0-9a-f]+) video_cyc=(\d+))/gm)) {
      if (m[1]) { frame = Number(m[1]); continue; }
      if (m[2]) { base = Number(m[2]); continue; }
      frameLen = Math.max(frameLen, Number(m[5]));
      writes.push({ t: frame, at: base + Number(m[5]), reg: parseInt(m[3], 16), val: parseInt(m[4], 16) });
    }
    frameLen = frameLen > 140000 ? 160256 : 133604; // PAL or NTSC ST frame
    const fps = ST_CLOCK / frameLen;
    const from = startVbl + SKIP_VBLS;
    const measuredHz = hits / ((RUN_VBLS - from) / fps);
    // Register snapshots per burst: a write more than 1 ms after the previous one starts a new burst (one play call).
    // Also snapshots on psgplay's sampling grid: fast tone effects (vibrato, arpeggio, timer effects) give the burst
    // snapshots several values per psgplay frame, so each channel is scored on the better of the two time bases. The
    // two emulators start at different times, so the grid is tried at 20 phases 1 ms apart (the best one is kept).
    // Both sides sample at twice the play rate: at 1/50 s a 54 or 59 Hz song (gwem/warpintr, yqn/ohbbaby) loses
    // values held for one play call, which shifts the rest of the psgplay list.
    // A grid sample is the period each channel held most in its interval (subFor fine reads), on both sides: an instant
    // read aliases a timer arpeggio faster than the grid (modmate/sitkoyin) differently on each emulator.
    const sampleHz = 2 * (rateHz || 50), gridMs = 1000 / sampleHz;
    const sub = subFor(sampleHz), fineN = new Array(20).fill(0), pend: number[][][] = Array.from({ length: 20 }, () => []);
    const regs = new Array(16).fill(0), snaps: number[][] = [], grids: number[][][] = Array.from({ length: 20 }, () => []);
    const tone = new Set<number>(), vol = new Set<number>();
    let prevAt = -1, n = 0, late = 0, gridAt = -1;
    for (const w of writes) {
      if (w.t > startVbl && prevAt >= 0 && w.at - prevAt > ST_CLOCK / 1000) snaps.push(tonePeriods(regs));
      if (w.t > startVbl) {
        if (gridAt < 0) gridAt = w.at;
        const tp = tonePeriods(regs);
        grids.forEach((g, k) => {
          while (w.at >= gridAt + ((fineN[k] * gridMs) / sub + k) * (ST_CLOCK / 1000)) {
            fineN[k]++; pend[k].push(tp);
            if (pend[k].length === sub) { g.push(...dominantPeriods(pend[k], sub)); pend[k] = []; }
          }
        });
      }
      prevAt = w.at;
      regs[w.reg & 15] = w.val;
      if (w.t < from) continue;
      n++;
      if (w.t >= RUN_VBLS - 2 * fps) late++;
      if (w.reg < 6) tone.add(((regs[(w.reg & ~1) + 1] & 15) << 8) | regs[w.reg & ~1]);
      if (w.reg >= 8 && w.reg <= 10) vol.add(w.val & 31);
    }
    const hl = changeLists(snaps.filter((_, i) => i > 0)), hgs = grids.map((g) => changeLists(g.filter((_, i) => i > 0)));
    // psgplay plays exactly the span the Hatari run captured (1/sampleHz frames): a slow song (loteksty/zatacka, one note
    // per 2.7 s) changes 8 times in Hatari's ~23 s, and a longer psgplay list scored that as 8 of 24.
    const pl = reference(Math.round(((RUN_VBLS - startVbl) / fps) * sampleHz), sampleHz) ?? [[], [], []];
    if (args.includes('--verbose')) for (let c = 0; c < 3; c++) console.log(`ch${c} psgplay ${pl[c].slice(0, 12).join(',')}\nch${c} hatari  ${hl[c].slice(0, 12).join(',')}`);
    const shares = pl.map((a, c) => { const b = matchShare(a, hl[c]); return b === null ? b : Math.max(b, ...hgs.map((hg) => matchShare(a, hg[c]) ?? 0)); })
      .filter((s): s is number => s !== null);
    const ref = shares.length ? shares.map((s) => s.toFixed(2)).join('/') : 'n/a';
    const halted = /halt|double bus/i.test(out);
    const pass = Number.isFinite(startVbl) && Math.abs(measuredHz - rateHz) <= rateHz * 0.1 && (tone.size >= 2 || vol.size >= 3)
      && late > 0 && !halted && (!shares.length || Math.max(...shares) >= 0.9);
    // Not applicable (owner 2026-12-15): an STE song played at its rate whose YM stays static plays through DMA sound
    // only, which the YM trace cannot judge (crazy_q/dma/knobhead).
    const na = !pass && dma && Number.isFinite(startVbl) && Math.abs(measuredHz - rateHz) <= rateHz * 0.1 && !halted && tone.size < 2 && vol.size < 3;
    return { pass, ...(na ? { na } : {}), inputHash, rateHz, measuredHz: Number(measuredHz.toFixed(1)), writes: n, toneValues: tone.size, volValues: vol.size, lateWrites: late, ref, ...(halted ? { note: 'CPU halted' } : {}) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

interface QuartetVerdict { pass: boolean; inputHash: string; volWritesPerSec: number; volLevels: number; lateWrites: number; note?: string }
const QUARTET_VBLS = 600;

/** The .4v song's .prg, or null when it has no bank or the original player refuses it (non-200 Hz). */
function quartetPrg(file: string): Uint8Array | null {
  const dir = path.dirname(file);
  const comp = new Map(readdirSync(dir).filter((n) => /^smp\.|\.set$/i.test(n)).map((n) => [n, new Uint8Array(readFileSync(path.join(dir, n))).buffer]));
  const set = findQuartetSamples(path.basename(file), comp);
  const song = new Uint8Array(readFileSync(file));
  return set && !quartetPrgRefusal(song) ? packQuartetPrg(song, set, quartetStReplay()) : null;
}

function checkQuartet(prg: Uint8Array): QuartetVerdict {
  const inputHash = createHash('sha1').update(prg).digest('hex').slice(0, 12);
  const dir = mkdtempSync(path.join(tmpdir(), 'stprg-'));
  try {
    const prgPath = path.join(dir, 'SONG.PRG'), trace = path.join(dir, 'ym.log');
    const r = spawnSync('perl', ['-e', 'alarm 120; exec @ARGV', 'nice', '-n', '19', 'hatari', '--confirm-quit', 'off', '--fast-forward', 'on', '--sound', 'off',
      '--trace', 'psg_write,video_vbl', '--trace-file', trace, '--run-vbls', String(QUARTET_VBLS), (writeFileSync(prgPath, prg), prgPath)],
    { cwd: dir, env: { ...process.env, SDL_VIDEODRIVER: 'dummy', SDL_AUDIODRIVER: 'dummy' }, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
    const out = `${r.stdout}${r.stderr}`;
    const text = existsSync(trace) ? readFileSync(trace, 'utf8') : '';
    // Per VBL, the YM volume writes; the digi plays from the first VBL with >= 20 of them.
    const perVbl = new Map<number, number>(); const levels = new Set<number>();
    let frame = 0;
    for (const m of text.matchAll(/^(?:VBL (\d+) |ym write data reg=0x([0-9a-f]+) val=0x([0-9a-f]+))/gm)) {
      if (m[1]) { frame = Number(m[1]); continue; }
      const reg = parseInt(m[2], 16);
      if (reg >= 8 && reg <= 10) { perVbl.set(frame, (perVbl.get(frame) ?? 0) + 1); levels.add(parseInt(m[3], 16) & 15); }
    }
    const playing = [...perVbl].filter(([, n]) => n >= 20).map(([f]) => f);
    const first = playing.length ? Math.min(...playing) : QUARTET_VBLS;
    let total = 0, late = 0;
    for (const [f, n] of perVbl) { if (f >= first) total += n; if (f >= QUARTET_VBLS - 100) late += n; }
    const volWritesPerSec = Math.round(total / Math.max(1, (QUARTET_VBLS - first) / 50));
    const halted = /halt|double bus/i.test(out);
    const pass = volWritesPerSec >= 2000 && levels.size >= 8 && late > 0 && !halted;
    return { pass, inputHash, volWritesPerSec, volLevels: levels.size, lateWrites: late, ...(halted ? { note: 'CPU halted' } : {}) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(path.join(d, f)).isDirectory() ? files(path.join(d, f)) : [path.join(d, f)]));
mkdirSync(path.dirname(RESULTS), { recursive: true });
const results: Record<string, Verdict> = existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS, 'utf8')) : {};
let failed = 0;
if (PSG) {
  // Every song of every .sqt; key "<file>#<song>". Same verdict as SNDH minus the psgplay reference (no SNDH to feed it).
  for (const file of files(SONGS).filter((f) => (SFX ? /\.doda$/i : /\.sqt$/i).test(f)).sort()) {
    const sqt = new Uint8Array(readFileSync(file));
    const songs = SFX ? findSpecialFxStEntries(sqt)?.songs ?? 0 : quartetSongBases(sqt).length;
    if (!songs) { console.log(`[REFUSED] ${path.relative(SONGS, file)}`); continue; }
    for (let s = 0; s < songs; s++) {
      const rel = `${path.relative(SONGS, file)}#${s + 1}`;
      if (arg('--only') && !rel.includes(arg('--only')!)) continue;
      const prg = SFX ? packSpecialFxStPrg(sqt, s) : packQuartetPsgPrg(sqt, s);
      const prev = results[rel];
      const hash = createHash('sha1').update(prg).digest('hex').slice(0, 12);
      if (args.includes('--failed') ? !prev || prev.pass : prev?.pass && prev.inputHash === hash && !arg('--only')) continue;
      const v = check(prg, SFX ? SPECIAL_FX_ST_RATE_HZ : QUARTET_PSG_RATE_HZ, () => null);
      results[rel] = v;
      writeFileSync(RESULTS, JSON.stringify(results, null, 2) + '\n');
      if (!v.pass) failed++;
      console.log(`${v.pass ? '[OK]' : '[FAIL]'} ${rel} rate=${v.rateHz} measured=${v.measuredHz} writes=${v.writes} tone=${v.toneValues} vol=${v.volValues} late=${v.lateWrites}${v.note ? ' ' + v.note : ''}`);
    }
  }
  process.exit(failed ? 1 : 0);
}
if (QUARTET) {
  const qr = results as unknown as Record<string, QuartetVerdict>;
  for (const file of files(SONGS).filter((f) => /\.4v$/i.test(f)).sort()) {
    const rel = path.relative(SONGS, file);
    if (arg('--only') && !rel.includes(arg('--only')!)) continue;
    const prg = quartetPrg(file);
    if (!prg) { console.log(`[SKIP] ${rel} (no bank or non-200 Hz)`); continue; }
    const prev = qr[rel];
    const hash = createHash('sha1').update(prg).digest('hex').slice(0, 12);
    if (args.includes('--failed') ? !prev || prev.pass : prev?.pass && prev.inputHash === hash && !arg('--only')) continue;
    const v = checkQuartet(prg);
    qr[rel] = v;
    writeFileSync(RESULTS, JSON.stringify(qr, null, 2) + '\n');
    if (!v.pass) failed++;
    console.log(`${v.pass ? '[OK]' : '[FAIL]'} ${rel} volWrites/s=${v.volWritesPerSec} levels=${v.volLevels} late=${v.lateWrites}${v.note ? ' ' + v.note : ''}`);
  }
  process.exit(failed ? 1 : 0);
}
for (const file of files(SONGS).sort()) {
  const rel = path.relative(SONGS, file);
  if (arg('--only') && !rel.includes(arg('--only')!)) continue;
  const prev = results[rel];
  const sndh = new Uint8Array(readFileSync(file));
  const hash = createHash('sha1').update(packSndhPrg(sndh).prg).digest('hex').slice(0, 12);
  if (args.includes('--failed') ? !prev || prev.pass || prev.na : (prev?.pass || prev?.na) && prev.inputHash === hash && !arg('--only')) continue;
  // The machine the song asks for: SNDH FLAG "e" = STE (DMA sound; on a plain ST its $FF89xx writes bus-error), and
  // Always STE: psgplay's cookie jar reports _MCH STE for every song, so Hatari must see the same machine.
  // 4 MB RAM because some rips use fixed buffers above 1 MB (napo/AF_Demo: $239E74).
  const flag = /FLAG([^\0]*)\0/.exec(new TextDecoder('latin1').decode(sndh.subarray(0, 2048)))?.[1] ?? '';
  const v = check(packSndhPrg(sndh).prg, readSndhInfo(sndh).rateHz, (frames, hz) => psgplayLists(sndh, readSndhInfo(sndh).defaultSubtune, frames, hz),
    ['--memsize', '4', '--machine', 'ste'], flag.includes('e'));
  results[rel] = v;
  writeFileSync(RESULTS, JSON.stringify(results, null, 2) + '\n');
  if (!v.pass && !v.na) failed++;
  console.log(`${v.pass ? '[OK]' : v.na ? '[N/A DMA-only]' : '[FAIL]'} ${rel} rate=${v.rateHz} measured=${v.measuredHz} writes=${v.writes} tone=${v.toneValues} vol=${v.volValues} late=${v.lateWrites} ref=${v.ref}${v.note ? ' ' + v.note : ''}`);
}
process.exit(failed ? 1 : 0);
