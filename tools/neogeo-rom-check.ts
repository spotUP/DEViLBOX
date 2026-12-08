// Headless check, Neo Geo route as ~/Code/ArcadeGame builds it: .fur -> furtool.py/nsstool (ngdevkit) -> nullsound Z80 driver (M1) + V ROM
// -> MAME neogeo (write tap on the YM2610 io ports, tools/neogeo-rom-check.lua) vs the Furnace CLI -vgmout stream of the same .fur.
// Usage: nice -n 19 npx tsx --tsconfig tsconfig.app.json tools/neogeo-rom-check.ts [--only <name>] [--failed] [--seconds N] [--detail]
// Songs: the YM2610 .fur under public/data/songs (devilbox/ironwing, devilbox/afterburn-run) plus the Neo Geo songs of tools/neogeo-compose (built through its run.ts).
// Pipeline = the game's own: a copy of ~/Code/ArcadeGame (ARCADEGAME overrides) with its music-map.yaml pointing at the song, built with its
// Makefile rules (patched SSG noise lib + nullsound.lib), the game's 68k ROM unchanged. The game sends its title-music command (id 4 = the song)
// at boot; commands the Z80 acked are recorded in the verdict. Scoring: key-on (FM key-on, SSG volume 0 -> on, ADPCM-A/B start) within 30 ms of
// Furnace's, same channel; pitch = Hz at key-on within 50 cents (FM, SSG, ADPCM-B rate); vol = each Furnace volume-register change
// (FM carrier TL, SSG 08-0A, ADPCM-B 1B) seen on the same channel in MAME within 30 ms. Both streams start at their own first key-on.
// Results: test-data/neogeo-rom-check.json (resumable; skips songs whose input hash matches). Needs mame, ngdevkit, the Furnace CLI.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { parseFurnaceSong } from '../src/lib/import/formats/FurnaceSongParser';
import { furnaceSongEndSeconds } from '../src/lib/import/formats/furnace/furnaceSongLength';

const ROOT = path.resolve(import.meta.dirname, '..');
const RESULTS = path.join(ROOT, 'test-data/neogeo-rom-check.json');
const TAP = path.join(ROOT, 'tools/neogeo-rom-check.lua');
const AG = process.env.ARCADEGAME ?? path.join(homedir(), 'Code/ArcadeGame');
// ONE ngdevkit copy: the vendored, patched one (third-party/ngdevkit/VENDORED.md) replaces the game's own furtool/nsstool
// and patched nullsound modules in the harness; the game's patch_nullsound_lib.py still links them against the Homebrew lib.
const NGDK = path.join(ROOT, 'third-party/ngdevkit');
const NGDK_TOOLS = ['tools/furtool.py', 'tools/nsstool.py'].map((f) => path.join(NGDK, f));
const AG_BUILD = ['Makefile', 'tools/patch_nullsound_lib.py'];
const NGDK_SOUND = ['nss-ssg.s', 'stream.s', 'nss-vol-step.s', 'ym2610.s', 'struct-fx.inc', 'pipeline.inc', 'timer.inc', 'align.inc'];
const FURNACE = process.env.FURNACE_CLI ?? '/Applications/Furnace.app/Contents/MacOS/furnace';
const HARNESS = path.join(tmpdir(), 'neogeo-rom-check-harness');
const MVS_CLK = 8_000_000;
const SONGS: { name: string; fur?: string; compose?: string }[] = [
  // Only YM2610 (0xa5/0xa6) modules: a YM2610B (0x9e) song has 6 FM channels, the Neo Geo 4, and furtool refuses it.
  ...['ironwing', 'afterburn-run'].map((n) => ({ name: n, fur: path.join(ROOT, `public/data/songs/devilbox/${n}.fur`) })),
  ...['gumbirds-title', 'gumbirds-arena', 'gumbirds-game-over', 'gumbirds-round-clear', 'neogeo-fx-tempo', 'neogeo-kit'].map((n) => ({ name: n, compose: n })),
];

interface Verdict { inputHash: string; pass: boolean; seconds: number; stage?: string; error?: string; commands?: string[]; mameStarts?: number; furnaceStarts?: number; keyOnMatch?: number; keyOnWithin150ms?: number; pitchMatch?: number; volMatch?: number; sampleMatch?: number; byChannel?: Record<string, string>; lint?: string[] }
type Start = { t: number; ch: string; hz: number; smp?: number }; // smp = ADPCM start address (sample identity)
type W = { t: number; port: number; reg: number; val: number };

const args = process.argv.slice(2);
const opt = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const only = opt('--only');
const failedOnly = args.includes('--failed');
const detail = args.includes('--detail');
const SECONDS = Number(opt('--seconds') ?? 20);

/** Decode YM2610 register writes (port 0 = A, 1 = B) to key-on starts with the channel's Hz at key-on (freq written within 50 ms after counts; the Z80 driver writes it up to ~40 ms after key-on). */
let lastT0 = 0;
function starts(w: W[], clk: number): Start[] {
  const mask: Record<string, number> = {}, fnum: Record<string, number> = {}, hi: Record<string, number> = {}, vol: Record<string, number> = {}, per: Record<string, number> = {};
  const out: (Start & { fix?: () => void })[] = [];
  const hzOf: Record<string, () => number> = {};
  let dn = 0;
  const fm = (ch: string) => () => { const v = fnum[ch] ?? 0; return ((v & 0x7ff) * (clk / 144)) / 2 ** (21 - ((v >> 11) & 7)); };
  const ssg = (n: number) => () => (per[`S${n}`] ? clk / 4 / 16 / per[`S${n}`] : 0);
  for (const c of ['F1', 'F2', 'F3', 'F4']) hzOf[c] = fm(c);
  for (let n = 0; n < 3; n++) hzOf[`S${n + 1}`] = ssg(n + 1);
  hzOf.B = () => (clk / 144) * (dn / 65536);
  const pend: { s: Start; ch: string }[] = [];
  const settle = (t: number) => { for (let i = pend.length - 1; i >= 0; i--) if (t - pend[i].s.t > 0.05) { pend[i].s.hz = hzOf[pend[i].ch](); pend.splice(i, 1); } };
  const on = (t: number, ch: string) => { const s = { t, ch, hz: hzOf[ch]?.() ?? 0 }; out.push(s); if (hzOf[ch]) pend.push({ s, ch }); };
  const aAddr: number[] = [], bAddr = [0, 0];
  const fmCh = (port: number, reg: number) => (reg & 3) === 0 || (reg & 3) === 3 ? undefined : `F${port * 2 + (reg & 3)}`;
  for (const x of w) {
    settle(x.t);
    const { port, reg, val, t } = x;
    if (port === 0 && reg === 0x28) {
      const c = val & 7; const idx = c === 1 ? 'F1' : c === 2 ? 'F2' : c === 5 ? 'F3' : c === 6 ? 'F4' : undefined;
      // a start = a slot going off -> on; the driver re-writes the same key-on mask (28=12 x5 in 4 ms), which the chip ignores
      if (idx) { if ((val >> 4) & ~(mask[idx] ?? 0)) on(t, idx); mask[idx] = val >> 4; }
    } else if (reg >= 0xa4 && reg <= 0xa6) { const c = fmCh(port, reg); if (c) hi[c] = val & 0x3f; }
    else if (reg >= 0xa0 && reg <= 0xa2) { const c = fmCh(port, reg); if (c) fnum[c] = ((hi[c] ?? 0) << 8) | val; }
    else if (port === 0 && reg < 6) { const n = (reg >> 1) + 1; const k = `S${n}`; const p = per[k] ?? 0; per[k] = reg & 1 ? (p & 0xff) | ((val & 0xf) << 8) : (p & 0xf00) | val; }
    else if (port === 0 && reg >= 8 && reg <= 10) { const k = `S${reg - 7}`; const v = val & 0x1f ? (val & 0x10 ? 15 : val & 0xf) : 0; if (v && !vol[k]) on(t, k); vol[k] = v; }
    else if (port === 0 && reg === 0x19) dn = (dn & 0xff00) | val;
    else if (port === 0 && reg === 0x1a) dn = (dn & 0xff) | (val << 8);
    else if (port === 0 && (reg === 0x12 || reg === 0x13)) bAddr[reg - 0x12] = val;
    else if (port === 0 && reg === 0x10 && val & 0x80) { on(t, 'B'); out.at(-1)!.smp = (bAddr[1] << 8) | bAddr[0]; }
    else if (port === 1 && reg >= 0x10 && reg <= 0x1d && (reg & 7) < 6) { const b = reg & 7; aAddr[b] = reg & 8 ? ((aAddr[b] ?? 0) & 0xff) | (val << 8) : ((aAddr[b] ?? 0) & 0xff00) | val; }
    else if (port === 1 && reg === 0x00 && !(val & 0x80)) for (let b = 0; b < 6; b++) if (val & (1 << b)) out.push({ t, ch: `A${b + 1}`, hz: 0, smp: aAddr[b] ?? 0 });
  }
  settle(1e9);
  out.sort((p, q) => p.t - q.t);
  const t0 = out[0]?.t ?? 0; lastT0 = t0;
  return out.map(({ t, ch, hz, smp }) => ({ t: t - t0, ch, hz, smp }));
}

/** Volume-register level per channel, relative to t0: FM = carrier TLs (0x40-0x4f; carriers by the algorithm in 0xb0-0xb2),
 * SSG = 08-0A (16 = envelope mode), ADPCM-B = 1B. Writes at one timestamp collapse to the last state (a write burst is one change). */
type Lv = { t: number; v: number[] };
const CARRIERS = [[3], [3], [3], [3], [1, 3], [1, 2, 3], [1, 2, 3], [0, 1, 2, 3]]; // slot index: 0 = S1 (+0), 1 = S2 (+8), 2 = S3 (+4), 3 = S4 (+c)
function levels(w: W[], t0: number): Record<string, Lv[]> {
  const tl: Record<string, number[]> = {}, alg: Record<string, number> = {}, out: Record<string, Lv[]> = {};
  const put = (ch: string, t: number, v: number[]) => {
    const l = (out[ch] ??= []), last = l.at(-1);
    if (last && last.t === t - t0) last.v = v; else if (!last || last.v.join() !== v.join()) l.push({ t: t - t0, v });
  };
  const fmV = (ch: string) => CARRIERS[alg[ch] ?? 7].map((i) => tl[ch]?.[i] ?? 127);
  for (const { port, reg, val, t } of w) {
    const c = reg & 3, ch = c === 0 || c === 3 ? undefined : `F${port * 2 + c}`;
    if (ch && reg >= 0x40 && reg <= 0x4f) { (tl[ch] ??= [127, 127, 127, 127])[[0, 2, 1, 3][(reg >> 2) & 3]] = val & 0x7f; put(ch, t, fmV(ch)); }
    else if (ch && reg >= 0xb0 && reg <= 0xb2) { alg[ch] = val & 7; put(ch, t, fmV(ch)); }
    else if (port === 0 && reg >= 8 && reg <= 10) put(`S${reg - 7}`, t, [val & 0x10 ? 16 : val & 0xf]);
    else if (port === 0 && reg === 0x1b) put('B', t, [val]);
  }
  return out;
}
/** Each Furnace level change counts as matched when the MAME level of that channel equals it (every value within `tol`) at some point in t +- 30 ms. */
function volScore(want: Record<string, Lv[]>, got: Record<string, Lv[]>, end: number) {
  const by: Record<string, [number, number]> = {}, miss: string[] = [];
  const eq = (a: number[], b: number[], tol: number) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) <= tol);
  for (const [ch, l] of Object.entries(want)) for (const e of l) {
    if (e.t < 0 || e.t > end) continue;
    const g = got[ch] ?? [], before = g.filter((x) => x.t <= e.t - 0.03).at(-1);
    const seen = [...(before ? [before] : []), ...g.filter((x) => x.t > e.t - 0.03 && x.t < e.t + 0.03)];
    const ok = seen.some((x) => eq(x.v, e.v, ch.startsWith('F') ? 1 : 0)); // FM TL tolerance 1 step (0.75 dB): volume scaling rounds
    const b = (by[ch] ??= [0, 0]); b[1]++; if (ok) b[0]++; else miss.push(`${e.t.toFixed(3)} ${ch} want [${e.v}] got ${seen.map((x) => `[${x.v}]`).join(' ') || 'none'}`);
  }
  return { by, miss };
}

/** ADPCM sample identity: the two streams lay samples out at different addresses, so a matched key-on pair counts when its
 * (Furnace address, MAME address) fits one one-to-one mapping per channel, built greedily from the most frequent pairings.
 * A kit collapsed to one sample maps several Furnace addresses to one MAME address and scores the extra ones as misses. */
function sampleScore(hit: [Start, Start][]) {
  const by: Record<string, [number, number]> = {}, miss: [Start, Start][] = [];
  let ok = 0;
  for (const c of new Set(hit.map(([w]) => w.ch))) {
    const h = hit.filter(([w]) => w.ch === c), n = new Map<string, number>();
    for (const [w, g] of h) n.set(`${w.smp} ${g.smp}`, (n.get(`${w.smp} ${g.smp}`) ?? 0) + 1);
    const fw = new Set<string>(), bw = new Set<string>(), good = new Set<string>();
    for (const [k] of [...n].sort((a, b) => b[1] - a[1])) { const [f, m] = k.split(' '); if (!fw.has(f) && !bw.has(m)) { fw.add(f); bw.add(m); good.add(k); } }
    const g = h.filter(([w, m]) => good.has(`${w.smp} ${m.smp}`)).length;
    by[c] = [g, h.length]; ok += g; miss.push(...h.filter(([w, m]) => !good.has(`${w.smp} ${m.smp}`)));
  }
  return { by, miss, ok, total: hit.length };
}

function readTap(file: string): { w: W[]; cmds: string[] } {
  const w: W[] = [], cmds: string[] = [], addr = [0, 0];
  for (const l of readFileSync(file, 'utf8').split('\n')) {
    const p = l.split(' '); if (p.length !== 3) continue; // MAME stops mid-line
    const t = Number(p[0]);
    if (p[1] === 'C') { cmds.push(p[2]); continue; }
    const port = Number(p[1]), v = parseInt(p[2], 16);
    if (port === 0 || port === 2) addr[port >> 1] = v; else w.push({ t, port: port >> 1, reg: addr[port >> 1], val: v });
  }
  return { w, cmds };
}

function readVgm(file: string): { w: W[]; clk: number; end: number } {
  const b = readFileSync(file); let p = 0x34 + b.readUInt32LE(0x34), s = 0; const w: W[] = [];
  const clk = b.readUInt32LE(0x4c) & 0x3fffffff;
  while (p < b.length) {
    const c = b[p++];
    if (c === 0x58 || c === 0x59) { w.push({ t: s / 44100, port: c - 0x58, reg: b[p], val: b[p + 1] }); p += 2; }
    else if (c === 0x61) { s += b.readUInt16LE(p); p += 2; }
    else if (c === 0x62) s += 735; else if (c === 0x63) s += 882; else if (c === 0x66) break;
    else if (c === 0x67) p += 6 + b.readUInt32LE(p + 2);
    else if (c >= 0x70 && c <= 0x7f) s += (c & 15) + 1; else if (c >= 0x80 && c <= 0x8f) s += c & 15;
    else if (c === 0x4f || c === 0x50) p += 1; else if (c >= 0x51 && c <= 0x5f) p += 2; else if (c >= 0xa0 && c <= 0xbf) p += 2; else if (c >= 0xc0 && c <= 0xdf) p += 3;
    else if (c === 0x90 || c === 0x91 || c === 0xe0) p += 4; else throw new Error(`vgm command ${c.toString(16)}`);
  }
  return { w, clk, end: s / 44100 };
}

const run = (cmd: string, a: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv; timeout?: number } = {}) =>
  execFileSync(cmd, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26, timeout: 600000, ...opts });

/** Copy the game once; the 68k ROM files stay symlinks into the game's build. */
function prepareHarness() {
  if (existsSync(path.join(HARNESS, 'Makefile'))) return;
  mkdirSync(HARNESS, { recursive: true });
  run('rsync', ['-a', '--exclude', 'build', '--exclude', '.git', '--exclude', 'thoughts', '--exclude', 'design', '--exclude', 'snap', `${AG}/`, `${HARNESS}/`]);
  mkdirSync(path.join(HARNESS, 'build/sound/sfx'), { recursive: true });
  mkdirSync(path.join(HARNESS, 'build/rom'), { recursive: true });
  copyFileSync(path.join(AG, 'build/sound/sfx/pop_a.wav'), path.join(HARNESS, 'build/sound/sfx/pop_a.wav'));
  for (const x of ['p1', 's1', 'c1', 'c2']) symlinkSync(path.join(AG, `build/rom/gumbirds-${x}.${x}`), path.join(HARNESS, `build/rom/gumbirds-${x}.${x}`));
  copyFileSync(path.join(AG, 'build/rom/neogeo.zip'), path.join(HARNESS, 'build/rom/neogeo.zip'));
  writeFileSync(path.join(HARNESS, 'assets/sound/sample-map.yaml'), '---\n- adpcm_a:\n    channel: 1\n    name: pop_a\n    uri: file://build/sound/sfx/pop_a.wav\n');
  writeFileSync(path.join(HARNESS, 'assets/sound/music-map.yaml'), '---\n- furnace:\n    name: inner\n    uri: file://assets/sound/music/inner.fur\n');
  rmSync(path.join(HARNESS, 'assets/sound/music'), { recursive: true, force: true }); mkdirSync(path.join(HARNESS, 'assets/sound/music'), { recursive: true });
}

/** .fur -> M1 + V1 -> cartridge zip and MAME hash file, with the game's own Makefile rules. */
function buildRom(fur: string): string {
  prepareHarness();
  copyFileSync(fur, path.join(HARNESS, 'assets/sound/music/inner.fur'));
  for (const f of NGDK_SOUND) copyFileSync(path.join(NGDK, 'nullsound', f), path.join(HARNESS, 'tools/nullsound', f));
  // the harness copy is made once; the lib patch rules (patched ym2610 module) follow the game's current files
  for (const f of AG_BUILD) copyFileSync(path.join(AG, f), path.join(HARNESS, f));
  rmSync(path.join(HARNESS, 'build/nss'), { recursive: true, force: true });
  rmSync(path.join(HARNESS, 'build/sound/driver.ihx'), { force: true });
  // build/samples.inc names the ADPCM samples vromtool pulls out of inner.fur (INNER_00_<SAMPLE>_START_LSB ...), but the
  // game's Makefile makes it depend on the sample/music YAML maps only, which never change here. A kept copy held the
  // previous song's sample names, so a .fur with other sample names (ironwing_kick) linked with undefined globals.
  rmSync(path.join(HARNESS, 'build/samples.inc'), { force: true });
  const R = path.join(HARNESS, 'build/rom'), q = path.join(homedir(), '.claude/bin/buildq');
  const mk = ['nice', '-n', '19', 'gmake', '-j3', `FURTOOL=${NGDK_TOOLS[0]}`, `NSSTOOL=${NGDK_TOOLS[1]}`, 'build/rom/gumbirds-v1.v1', 'build/rom/gumbirds-m1.m1'];
  rmSync(path.join(R, 'gumbirds-m1.m1'), { force: true }); rmSync(path.join(R, 'gumbirds-v1.v1'), { force: true });
  // V ROM + sample map first: the M1 instruments file .includes build/samples.inc, but no rule makes its .rel depend on
  // it, so under -j3 the M1 make assembled it while vromtool was still writing it (".include/.incbin file error").
  try { for (const t of [mk.slice(0, -1).concat('build/samples.inc'), mk.slice(0, -2).concat(mk.at(-1)!)]) run(existsSync(q) ? q : t[0], existsSync(q) ? ['--purpose', 'neogeo agent: rom check', '--', ...t] : t.slice(1), { cwd: HARNESS, timeout: 0 }); }  // no timeout: buildq queue waits can exceed 10 min
  catch (e) {
    const x = e as { stdout?: string; stderr?: string }, m = `${x.stdout ?? ''}\n${x.stderr ?? e}`;
    // keep the cause lines (linker undefined globals, assembler errors, ENOSPC), not only make's closing "Error 2"
    throw new Error(`build: ${(m.match(/(AssertionError|Undefined Global|No space left|error)[^\n]*/gi) ?? [m.slice(-300)]).slice(-3).join(' | ')}`);
  }
  const rom = ['-p', `${R}/gumbirds-p1.p1`, '-c', `${R}/gumbirds-c1.c1`, `${R}/gumbirds-c2.c2`, '-v', `${R}/gumbirds-v1.v1`, '-s', `${R}/gumbirds-s1.s1`, '-m', `${R}/gumbirds-m1.m1`, '-n', 'gumbirds'];
  run('romtool.py', ['-b', 'cartridge', '-f', 'zip', ...rom, '-o', `${R}/gumbirds.zip`]);
  run('romtool.py', ['-b', 'hash', '-f', 'mame', ...rom, '-l', 'Gumbirds', '-o', `${R}/neogeo.xml`]);
  return R;
}

const results: Record<string, Verdict> = existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS, 'utf8')) : {};
// A row for a song no longer in SONGS is a stale verdict (the YM2610B module dropped in a3fc7eeab kept failing in the file).
const stale = Object.keys(results).filter((k) => !SONGS.some((s) => s.name === k));
if (stale.length) { for (const k of stale) delete results[k]; writeFileSync(RESULTS, `${JSON.stringify(results, null, 1)}\n`); console.log(`[PRUNE] ${stale.join(', ')}`); }
const toolHash = [TAP, import.meta.filename, ...NGDK_TOOLS, ...NGDK_SOUND.map((x) => path.join(NGDK, 'nullsound', x)), ...AG_BUILD.map((x) => path.join(AG, x))]
  .reduce((h, f) => h.update(readFileSync(f)), createHash('sha1')).digest('hex');
for (const song of SONGS) {
  if (only && song.name !== only) continue;
  if (failedOnly && results[song.name]?.pass !== false) continue;
  const dir = mkdtempSync(path.join(tmpdir(), 'ngrom-'));
  let v: Verdict = { inputHash: '', pass: false, seconds: SECONDS };
  try {
    let fur = song.fur, lint: string[] = [];
    if (song.compose) { fur = path.join(dir, `${song.compose}.fur`); 
      // run.ts exits 1 when the linter reports lossy items but still writes the .fur; keep the lint lines in the verdict
      try { run('npx', ['tsx', '--tsconfig', 'tsconfig.app.json', 'tools/neogeo-compose/run.ts', song.compose, fur], { cwd: ROOT }); }
      catch (e) { lint = String((e as { stdout?: string }).stdout ?? '').split('\n').filter((l) => l.includes('[LINT]')); if (!existsSync(fur)) throw e; } }
    const inputHash = createHash('sha1').update(readFileSync(fur!)).update(toolHash).update(String(SECONDS)).digest('hex');
    v.inputHash = inputHash;
    if (!only && !failedOnly && results[song.name]?.inputHash === inputHash) { console.log(`[SKIP] ${song.name}`); continue; }
    v.stage = 'build'; if (lint.length) v.lint = lint;
    const R = buildRom(fur!);
    v.stage = 'mame';
    run('mame', ['-window', '-nomaximize', '-video', 'none', '-sound', 'none', '-nothrottle', '-seconds_to_run', String(SECONDS), '-noautosave', '-skip_gameinfo', '-hash', R, '-rp', R,
      '-nvram_directory', path.join(dir, 'nv'), '-cfg_directory', path.join(dir, 'cfg'), '-autoboot_script', TAP, 'neogeo', '-cart1', 'gumbirds'],
      { env: { ...process.env, SDL_VIDEODRIVER: 'dummy', TAP_OUT: path.join(dir, 'tap') }, timeout: (SECONDS + 120) * 1000 });
    const tap = readTap(path.join(dir, 'tap'));
    if (process.env.NGROM_KEEP_TAP) copyFileSync(path.join(dir, 'tap'), process.env.NGROM_KEEP_TAP); // debug: keep the raw MAME write tap
    const got = starts(tap.w, MVS_CLK).filter((g) => g.t < SECONDS - 1);
    const gotT0 = lastT0;
    v = { ...v, commands: tap.cmds.slice(0, 8), mameStarts: got.length, pass: got.length > 0 };
    v.stage = 'furnace';
    run(FURNACE, ['-console', '-nostatus', '-nocontrols', '-noreport', '-loglevel', 'error', '-loops', '0', '-vgmout', path.join(dir, 'f.vgm'), fur!], { timeout: 120000 });
    const vgm = readVgm(path.join(dir, 'f.vgm'));
    // Furnace ends the render after the first tick of the loop-back row, so the key-ons it writes at the very end are the
    // song restarting. A song without 0B stops in nullsound (NSS_END), but Furnace's automatic trailing render wraps it to
    // order 0 and plays on: compare only up to the song end measured from the .fur pattern data. Times here are relative
    // to the first key-on, so the window is song end minus the start of the first-note row.
    const all = starts(vgm.w, vgm.clk), wantT0 = lastT0;
    const furBuf = readFileSync(fur!);
    const timing = furnaceSongEndSeconds(await parseFurnaceSong(furBuf.buffer.slice(furBuf.byteOffset, furBuf.byteOffset + furBuf.length)));
    const songEnd = timing && timing.end - timing.firstNote - 1e-3; // 1 ms: the restart key-on lands on the song-end tick
    const end = Math.min(SECONDS - 2, songEnd ?? vgm.end - wantT0 - 1e-6);
    const want = all.filter((e) => e.t < end);
    // count MAME in the same window: MAME runs to SECONDS - 1 and keeps looping past the end of the Furnace render
    const gotIn = got.filter((g) => g.t < end); v.mameStarts = gotIn.length;
    // one-to-one, nearest first: each MAME key-on pairs with at most one Furnace key-on of its channel within 30 ms. The first
    // match in range let one MAME key-on serve several Furnace ones, and with extended FM (all four operators key-on as F2)
    // paired an operator with a neighbouring operator's onset (-25 ms worst on F2).
    const cand = want.flatMap((w) => got.filter((g) => g.ch === w.ch && Math.abs(g.t - w.t) < 0.03).map((g) => [w, g] as const))
      .sort(([w1, g1], [w2, g2]) => Math.abs(g1.t - w1.t) - Math.abs(g2.t - w2.t));
    const match = new Map<Start, Start>(), used = new Set<Start>();
    for (const [w, g] of cand) if (!match.has(w) && !used.has(g)) { match.set(w, g); used.add(g); }
    const pairs = want.map((w) => [w, match.get(w)] as const);
    const hit = pairs.filter(([, g]) => g);
    // miss analysis: signed delta (MAME - Furnace) to the nearest same-channel MAME key-on; late = driver timing, none = lost row
    const nearest = (w: Start) => got.filter((g) => g.ch === w.ch).reduce<number | undefined>((b, g) => (b === undefined || Math.abs(g.t - w.t) < Math.abs(b) ? g.t - w.t : b), undefined);
    const missD = pairs.filter(([, g]) => !g).map(([w]) => ({ w, d: nearest(w) }));
    if (detail) { const n = (l: Start[]) => JSON.stringify(Object.fromEntries([...new Set(l.map((x) => x.ch))].sort().map((c) => [c, l.filter((x) => x.ch === c).length]))); console.log(`  STARTS furnace ${n(want)} mame ${n(gotIn)}`); }
    if (detail) for (const g of gotIn.filter((g) => !want.some((w) => w.ch === g.ch && Math.abs(g.t - w.t) < 0.03))) console.log(`  EXTRA ${g.t.toFixed(3)} ${g.ch}`);
    const loose = pairs.filter(([w, g]) => g || (nearest(w) !== undefined && Math.abs(nearest(w)!) < 0.15)).length;
    if (detail) for (const { w } of missD.filter((m) => m.w.ch.startsWith('S') && m.d !== undefined && Math.abs(m.d) > 0.15)) {
      // raw SSG volume writes (reg 8-10) of the missed channel around the miss, both streams, times relative to their own first key-on
      const reg = 7 + Number(w.ch[1]), dump = (x: W[], t0: number) => x.filter((e) => e.port === 0 && e.reg === reg && e.t - t0 > w.t - 0.3 && e.t - t0 < w.t + 0.1).map((e) => `${((e.t - t0) * 1000).toFixed(0)}:${e.val}`).join(' ');
      console.log(`  VOLW ${w.t.toFixed(3)} ${w.ch} furnace [${dump(vgm.w, wantT0)}] mame [${dump(tap.w, gotT0)}]`);
    }
    if (detail) {
      const bins = [0.03, 0.06, 0.1, 0.15, 0.3, 1, 1e9], h: Record<string, number> = {};
      for (const { w, d } of missD) { const k = d === undefined ? 'none' : `${d < 0 ? '-' : '+'}${bins.find((x) => Math.abs(d) < x)}`; h[`${w.ch} ${k}`] = (h[`${w.ch} ${k}`] ?? 0) + 1; console.log(`  MISS ${w.t.toFixed(3)} ${w.ch} nearest ${d === undefined ? 'none' : `${(d * 1000).toFixed(0)} ms`}`); }
      console.log('  miss histogram (channel, sign, |delta| < s):', JSON.stringify(h));
      // onset timing of matched key-ons, MAME - Furnace in ms: mean, worst |d|, spread (sd), and drift (last-second mean - first-second mean)
      const ms = (l: (readonly [Start, Start | undefined])[]) => { const d = l.map(([w, g]) => (g!.t - w.t) * 1000); if (!d.length) return 'none';
        const m = d.reduce((a, b) => a + b, 0) / d.length, sd = Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / d.length);
        const tm = (lo: number, hi: number) => { const x = l.filter(([w]) => w.t >= lo && w.t < hi).map(([w, g]) => (g!.t - w.t) * 1000); return x.length ? x.reduce((a, b) => a + b, 0) / x.length : NaN; };
        return `n ${d.length} mean ${m.toFixed(2)} worst ${Math.max(...d.map(Math.abs)).toFixed(2)} sd ${sd.toFixed(2)} drift ${(tm(end - 3, end) - tm(0, 3)).toFixed(2)}`; };
      console.log(`  TIMING all ${ms(hit)}`);
      for (const c of [...new Set(hit.map(([w]) => w.ch))].sort()) console.log(`  TIMING ${c} ${ms(hit.filter(([w]) => w.ch === c))}`);
    }
    const vs = volScore(levels(vgm.w, wantT0), levels(tap.w, gotT0), Math.min(SECONDS - 2, songEnd ?? vgm.end - wantT0));
    if (detail) for (const m of vs.miss) console.log(`  VOLMISS ${m}`);
    const tone = hit.filter(([w]) => w.hz > 0);
    const cents = (a: Start, b: Start) => Math.round(1200 * Math.log2(b.hz / a.hz));
    const ok = (w: Start, g: Start) => g.hz > 0 && Math.abs(cents(w, g)) < 50;
    // SSG pitch miss: raw period writes (reg 2n, 2n+1) of the channel from 0.1 s before to 0.1 s after the key-on, both streams
    const perW = (x: W[], t0: number, ch: string, t: number) => x.filter((e) => e.port === 0 && e.reg >> 1 === Number(ch[1]) - 1 && e.reg < 6 && e.t - t0 > t - 0.1 && e.t - t0 < t + 0.1).map((e) => `${((e.t - t0) * 1000).toFixed(0)}:${e.reg}=${e.val}`).join(' ');
    if (detail) for (const [w, g] of tone) if (!ok(w, g!)) console.log(`  ${w.t.toFixed(3)} ${w.ch} want ${w.hz.toFixed(1)} got ${g!.hz.toFixed(1)} Hz${w.ch.startsWith('S') ? ` furnace [${perW(vgm.w, wantT0, w.ch, w.t)}] mame [${perW(tap.w, gotT0, w.ch, w.t)}]` : ''}`);
    const pct = (a: number, b: number) => (b ? Math.round((a / b) * 10000) / 100 : 0);
    const smp = sampleScore(hit.filter(([w]) => w.smp !== undefined) as [Start, Start][]);
    if (detail) for (const [w, g] of smp.miss) console.log(`  SAMPLE ${w.t.toFixed(3)} ${w.ch} furnace ${w.smp!.toString(16)} mame ${g.smp!.toString(16)}`);
    const chs = [...new Set(want.map((w) => w.ch))].sort();
    v.byChannel = Object.fromEntries(chs.map((c) => { const p = pairs.filter(([w]) => w.ch === c); const h = p.filter(([, g]) => g); return [c, `${h.length}/${p.length} key-on, ${h.filter(([w, g]) => w.hz > 0 && ok(w, g!)).length}/${h.filter(([w]) => w.hz > 0).length} pitch, ${vs.by[c]?.[0] ?? 0}/${vs.by[c]?.[1] ?? 0} vol${smp.by[c] ? `, ${smp.by[c][0]}/${smp.by[c][1]} sample` : ''}`]; }));
    if (smp.total) v.sampleMatch = pct(smp.ok, smp.total);
    const vt = Object.values(vs.by).reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]); v.volMatch = pct(vt[0], vt[1]);
    Object.assign(v, { furnaceStarts: want.length, keyOnMatch: pct(hit.length, want.length), keyOnWithin150ms: pct(loose, want.length), pitchMatch: pct(tone.filter(([w, g]) => ok(w, g!)).length, tone.length) });
    v.stage = undefined;
  } catch (e) {
    v.error = e instanceof Error ? e.message : String(e); v.pass = false;
  } finally { rmSync(dir, { recursive: true, force: true }); }
  if (!v.inputHash && !v.error) continue;
  v.inputHash ||= 'none';
  results[song.name] = v;
  mkdirSync(path.dirname(RESULTS), { recursive: true });
  writeFileSync(RESULTS, `${JSON.stringify(results, null, 1)}\n`);
  console.log(`[${v.pass ? 'PASS' : 'FAIL'}] ${song.name} ${JSON.stringify({ ...v, inputHash: undefined })}`);
}
