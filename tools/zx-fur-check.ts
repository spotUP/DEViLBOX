// Headless check of our own ZX Spectrum 128 player for Furnace AY songs (public/zx/furplayer.asm + src/lib/export/zx/furSong.ts):
// .fur -> furnaceToZx -> buildFurTap -> MAME spec128 (log of the AY writes at the end of each player tick) against Furnace's own VGM render.
// Usage: nice -n 19 npx tsx --tsconfig tsconfig.app.json tools/zx-fur-check.ts [--only <name>] [--failed] [--frames N] [--dump a-b] [--bank-size N]
// Results: test-data/zx-fur-check.json (a song whose input hash matches a recorded verdict is skipped).
// Pass = every tick has the same AY registers R0-R12 as Furnace and the same writes to R13. The song is converted for its own chip clock,
// so the numbers must be equal; the exported tape uses the Spectrum's clock.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { buildFurTap, furnaceToZx } from '../src/lib/export/zx/furSong';
import { playerHzFor } from '../src/lib/export/zx/pt3Song';
import { parseFurnaceSong } from '../src/lib/import/formats/FurnaceSongParser';

const ROOT = path.resolve(import.meta.dirname, '..');
const RESULTS = path.join(ROOT, 'test-data/zx-fur-check.json');
const SONGS = path.join(ROOT, 'public/data/songs/furnace/ay8910');
const BIN = readFileSync(path.join(ROOT, 'public/zx/furplayer.bin'));
const META = JSON.parse(readFileSync(path.join(ROOT, 'public/zx/furplayer.json'), 'utf8'));
const FURNACE = ['/Applications/Furnace.app/Contents/MacOS/furnace', path.join(ROOT, 'third-party/furnace-master/build-headless/build/furnace')].find((f) => existsSync(f)) ?? 'furnace';
const MASK = [0xff, 0x0f, 0xff, 0x0f, 0xff, 0x0f, 0x1f, 0x3f, 0x1f, 0x1f, 0x1f, 0xff, 0xff, 0x0f];

const args = process.argv.slice(2);
const arg = (k: string): string | undefined => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const only = arg('--only');
const FRAMES = Number(arg('--frames') ?? 9000);
const DUMP = arg('--dump')?.split('-').map(Number);
/** --bank-size N: pretend a bank holds N bytes, so a short song is spread over several 128K banks. Not recorded. */
const BANK = Number(arg('--bank-size') ?? 0);
if (BANK) META.bankSize = BANK;
const say = console.log;
console.log = () => {}; // the parser logs every song in detail

/** R0-R13 at the end of a tick, then the number of writes to R13 in it. */
type Regs = number[];
interface Verdict { inputHash: string; pass: boolean; frames: number; badFrames: number; byReg: Record<string, number>; first?: string; ticks?: number; bytes?: number; banks?: number; hz?: number; maxCycles?: number; warnings?: string[]; error?: string }

const LUA = (out: string, frames: number, startTick: number): string => `
local out = io.open("${out}", "w")
local cpu = manager.machine.devices[":maincpu"]
local regs, sel, n, env, begun = {}, 0, 0, 0, 0
fr = 0
for i = 0, 15 do regs[i] = 0 end
ay = cpu.spaces["io"]:install_write_tap(0, 0xffff, "ay", function(off, data, mask)
  if (off & 0xc002) == 0xc000 then sel = data & 15
  elseif (off & 0xc002) == 0x8000 then regs[sel] = data; if sel == 13 then env = env + 1 end end
end)
play = cpu.spaces["program"]:install_read_tap(${startTick}, ${startTick}, "play", function(off, data, mask) begun = manager.machine.time:as_double() end)
tick = cpu.spaces["program"]:install_write_tap(${META.tickAddress}, ${META.tickAddress}, "tick", function(off, data, mask)
  if begun == 0 or n >= ${frames} then return end
  local t = {}
  for i = 0, 13 do t[#t + 1] = string.format("%02x", regs[i]) end
  out:write(table.concat(t), string.format("%02x %.7f", env, manager.machine.time:as_double() - begun), "\\n")
  env = 0; n = n + 1
  if n >= ${frames} then out:close(); manager.machine:exit() end
end)
enter = manager.machine.ioport.ports[":LINE6"].fields["ENTER"]
emu.register_frame_done(function()
  fr = fr + 1
  enter:set_value((fr > 200 and fr < 210) and 1 or 0)
  if fr == 215 then manager.machine.cassettes[":cassette"]:play() end
end)
`;

function mameRegs(tap: string, frames: number, dir: string): { regs: Regs[]; maxCycles: number } {
  const log = path.join(dir, 'ay.log'), lua = path.join(dir, 'ay.lua');
  writeFileSync(lua, LUA(log, frames, META.playAddress));
  try {
    execFileSync('nice', ['-n', '19', 'mame', 'spec128', '-rompath', path.join(homedir(), 'mame/roms'), '-cfg_directory', dir, '-nvram_directory', dir, '-cassette', tap, '-video', 'none', '-sound', 'none', '-nothrottle',
      '-skip_gameinfo', '-seconds_to_run', '1500', '-autoboot_script', lua], { timeout: 900000, stdio: 'ignore' });
  } catch { /* the exit code of a run ended by the script is not trusted; the log decides */ }
  const lines = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter((l) => l.length > 31) : [];
  return { regs: lines.map((l) => Array.from({ length: 15 }, (_, i) => parseInt(l.slice(i * 2, i * 2 + 2), 16))), maxCycles: Math.round(Math.max(0, ...lines.map((l) => Number(l.slice(31)))) * 3546900) };
}

function furnaceRegs(furPath: string, frames: number, dir: string, tempo: Array<{ tick: number; hz: number }>): { regs: Regs[]; clock: number } {
  const vgm = path.join(dir, 'r.vgm');
  execFileSync('nice', ['-n', '19', FURNACE, '-console', '-nostatus', '-nocontrols', '-noreport', '-loglevel', 'error', '-loops', '3', '-vgmout', vgm, furPath], { timeout: 300000, stdio: 'ignore' });
  const b = readFileSync(vgm), regs: Regs[] = [], cur: Regs = new Array(15).fill(0);
  let i = 0x34 + b.readUInt32LE(0x34), sample = 0;
  // sample at which the current tick ends; a write in the first half of a tick belongs to it
  let end = 0, per = 0, next = 0;
  const step = (): void => { while (tempo[next + 1] && tempo[next + 1].tick <= regs.length) next++; per = 44100 / tempo[next].hz; end += per; };
  step();
  const flush = (to: number): void => { while (regs.length < frames && to >= end - per / 2) { regs.push([...cur]); cur[14] = 0; step(); } };
  while (i < b.length) {
    const c = b[i];
    if (c === 0x66) break;
    if (c === 0xa0) { flush(sample); if (b[i + 1] < 14) { cur[b[i + 1]] = b[i + 2]; if (b[i + 1] === 13) cur[14]++; } i += 3; }
    else if (c === 0x61) { sample += b.readUInt16LE(i + 1); i += 3; }
    else if (c === 0x62) { sample += 735; i++; }
    else if (c === 0x63) { sample += 882; i++; }
    else if (c >= 0x70 && c <= 0x7f) { sample += (c & 15) + 1; i++; }
    else if (c === 0x67) i += 7 + b.readUInt32LE(i + 3);
    else if (c >= 0x30 && c <= 0x3f) i += 2;
    else if ((c >= 0x40 && c <= 0x5f) || (c >= 0xa0 && c <= 0xbf)) i += 3;
    else if (c >= 0xc0 && c <= 0xdf) i += 4;
    else if (c >= 0xe0) i += 5;
    else throw new Error(`VGM command ${c.toString(16)} at ${i}`);
  }
  flush(sample);
  return { regs, clock: b.readUInt32LE(0x74) & 0x3fffffff };
}

const hex = (r: Regs | undefined): string => (r ? r.map((v, i) => (v & (MASK[i] ?? 0xff)).toString(16).padStart(2, '0')).join(' ') : '-');
const results: Record<string, Verdict> = existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS, 'utf8')) : {};
const toolHash = createHash('sha1').update(BIN).update(readFileSync(import.meta.filename)).update(readFileSync(path.join(ROOT, 'src/lib/export/zx/furSong.ts'))).digest('hex');
for (const name of readdirSync(SONGS).filter((f) => f.endsWith('.fur')).map((f) => f.slice(0, -4))) {
  if (only ? name !== only : args.includes('--failed') && results[name]?.pass !== false) continue;
  const furPath = path.join(SONGS, `${name}.fur`), fur = readFileSync(furPath);
  const inputHash = createHash('sha1').update(fur).update(toolHash).update(String(FRAMES)).digest('hex');
  if (!BANK && !only && !args.includes('--failed') && results[name]?.inputHash === inputHash) { say(`[SKIP] ${name}`); continue; }
  const dir = mkdtempSync(path.join(tmpdir(), 'zxfur-'));
  let v: Verdict;
  try {
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length));
    const hz = playerHzFor(m), convert = (clock?: number) => furnaceToZx(m, META, { title: m.name || name, author: m.author, clock });
    const ref = furnaceRegs(furPath, FRAMES, dir, convert().tempo), song = convert(ref.clock);
    const tap = buildFurTap(song, { bytes: new Uint8Array(BIN), ...META }, (m.name || name).slice(0, 10), hz);
    writeFileSync(path.join(dir, 'song.tap'), tap);
    let got = mameRegs(path.join(dir, 'song.tap'), ref.regs.length, dir);
    if (got.regs.length === 0) got = mameRegs(path.join(dir, 'song.tap'), ref.regs.length, dir); // MAME sometimes leaves without loading the tape
    const byReg: Record<string, number> = {};
    let badFrames = 0, first: string | undefined;
    ref.regs.forEach((r, t) => {
      const g = got.regs[t];
      if (!g) return;
      const bad = r.map((_, i) => i).filter((i) => ((r[i] ^ g[i]) & (MASK[i] ?? 0xff)) !== 0);
      for (const i of bad) byReg[i === 14 ? 'R13 writes' : `R${i}`] = (byReg[i === 14 ? 'R13 writes' : `R${i}`] ?? 0) + 1;
      if (bad.length) { badFrames++; first ??= `tick ${t} R${bad.join(',')}\n    fur ${hex(r)}\n    zx  ${hex(g)}`; }
      if (DUMP && t >= DUMP[0] && t <= DUMP[1]) say(`${t}\n  fur ${hex(r)}\n  zx  ${hex(g)}`);
    });
    v = { inputHash, pass: badFrames === 0 && got.regs.length === ref.regs.length && ref.regs.length > 0, frames: got.regs.length, badFrames, byReg, first, ticks: song.ticks, bytes: song.common.length + song.banks.reduce((n, x) => n + x.length, 0), banks: song.banks.length, hz, maxCycles: got.maxCycles, warnings: song.warnings };
    if (got.regs.length < ref.regs.length) v.error = `the player ran ${got.regs.length} of ${ref.regs.length} ticks`;
  } catch (e) {
    v = { inputHash, pass: false, frames: 0, badFrames: 0, byReg: {}, error: e instanceof Error ? e.message : String(e) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
  results[name] = v;
  if (!BANK) writeFileSync(RESULTS, `${JSON.stringify(results, null, 1)}\n`);
  say(`${v.pass ? '[OK]' : '[FAIL]'} ${name} ticks=${v.frames} different=${v.badFrames} ${JSON.stringify(v.byReg)} song=${v.ticks} bytes=${v.bytes} banks=${v.banks} maxCycles=${v.maxCycles} ${(v.warnings ?? []).join('; ')}${v.error ? ` error=${v.error}` : ''}${v.first ? `\n  first: ${v.first}` : ''}`);
}
