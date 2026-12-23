// Headless check, ZX Spectrum 128 tape of a .pt3 song (Export dialog tile): corpus .pt3 -> parseZxtuneFile -> exportPt3
// (grid written back) -> packPt3Tap -> MAME spec128 autoload, AY register writes logged per 50 Hz frame.
// Usage: nice -n 19 npx tsx --tsconfig tsconfig.app.json tools/zx-pt3-tap-check.ts [--only <file substring>] [--rows N]
// Pass = the player ran, and per channel the AY tone at each grid note's row start is that note at one constant
// semitone offset (the module's tone table vs the grid's note numbering) for >= 90% of the first N (64) rows' notes.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { parseZxtuneFile } from '../src/lib/import/formats/ZxtuneParser';
import { exportPt3 } from '../src/lib/export/Pt3Exporter';
import { packPt3Tap } from '../src/lib/export/zx/zxPt3Export';

const ROOT = path.resolve(import.meta.dirname, '..');
const SONGS = path.join(ROOT, 'public/data/songs/pt3');
const BIN = readFileSync(path.join(ROOT, 'public/zx/pt3player.bin'));
const META = JSON.parse(readFileSync(path.join(ROOT, 'public/zx/pt3player.json'), 'utf8'));
const ZX_CLOCK = 1773400;
const args = process.argv.slice(2);
const arg = (k: string): string | undefined => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const ROWS = Number(arg('--rows') ?? 64);
const createPt3 = async () => (await import('../public/pt3/Pt3Edit.js')).default({ locateFile: (f: string) => path.join(ROOT, 'public/pt3', f) });

// Same AY tap as tools/zx-pt3-check.ts: ENTER on the 128 menu (Tape Loader), then play; log from the first volume write.
const LUA = (outFile: string, frames: number): string => `
local out = io.open("${outFile}", "w")
local sp = manager.machine.devices[":maincpu"].spaces["io"]
local regs, sel, started, n = {}, 0, false, 0
fr = 0
for i = 0, 15 do regs[i] = 0 end
tap_keep = sp:install_write_tap(0, 0xffff, "ay", function(off, data, mask)
  if (off & 0xc002) == 0xc000 then sel = data & 15
  elseif (off & 0xc002) == 0x8000 then regs[sel] = data; if fr > 300 and sel >= 8 and sel <= 10 then started = true end end
end)
enter = manager.machine.ioport.ports[":LINE6"].fields["ENTER"]
local cass = manager.machine.cassettes[":cassette"]
emu.register_frame_done(function()
  fr = fr + 1
  enter:set_value((fr > 200 and fr < 210) and 1 or 0)
  if fr == 215 then cass:play() end
  if not started then return end
  local t = {}
  for i = 0, 13 do t[#t + 1] = string.format("%02x", regs[i]) end
  out:write(table.concat(t), "\\n")
  n = n + 1
  if n >= ${frames} then out:close(); manager.machine:exit() end
end)
`;

function mameRegs(tap: string, frames: number, dir: string): number[][] {
  const log = path.join(dir, 'ay.log'), lua = path.join(dir, 'ay.lua');
  writeFileSync(lua, LUA(log, frames));
  try {
    execFileSync('nice', ['-n', '19', 'mame', 'spec128', '-rompath', path.join(homedir(), 'mame/roms'), '-cfg_directory', dir, '-nvram_directory', dir, '-cassette', tap, '-video', 'none', '-sound', 'none',
      '-nothrottle', '-skip_gameinfo', '-seconds_to_run', '600', '-autoboot_script', lua], { timeout: 600000, stdio: 'ignore' });
  } catch { /* a script-ended run's exit code is not trusted; the log decides */ }
  if (!existsSync(log)) return [];
  return readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => Array.from({ length: 14 }, (_, i) => parseInt(l.slice(i * 2, i * 2 + 2), 16)));
}

/** Semitone (MIDI numbering) the channel's tone plays in frame r, or null when tone is off or silent. */
function semitone(r: number[], ch: number): number | null {
  const p = r[ch * 2] | ((r[ch * 2 + 1] & 15) << 8);
  if (p === 0 || (r[7] & (1 << ch)) || (r[8 + ch] & 31) === 0) return null;
  return Math.round(69 + 12 * Math.log2(ZX_CLOCK / (16 * p) / 440));
}

let failed = 0;
for (const file of readdirSync(SONGS).filter((f) => f.endsWith('.pt3') && (!arg('--only') || f.includes(arg('--only')!)))) {
  const raw = readFileSync(path.join(SONGS, file));
  const song = await parseZxtuneFile(file, raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length), createPt3);
  // Grid rows in play order with their start frame (speed = frames per row; PT3 delay effect 0x0F changes it).
  const rows: { frame: number; notes: (number | null)[] }[] = [];
  let speed = song.initialSpeed, frame = 0;
  for (const pos of song.songPositions) {
    for (const cells of song.patterns[pos].channels[0].rows.map((_, r) => song.patterns[pos].channels.slice(0, 3).map((c) => c.rows[r]))) {
      if (rows.length >= ROWS) break;
      for (const c of cells) for (const [t, v] of [[c.effTyp, c.eff], [c.effTyp2, c.eff2]]) if (t === 0x0f && v) speed = v;
      rows.push({ frame, notes: cells.map((c) => (c.note > 0 && c.note < 97 ? c.note : null)) });
      frame += speed;
    }
  }
  const { data } = await exportPt3(song);
  const dir = mkdtempSync(path.join(tmpdir(), 'zxpt3tap-'));
  try {
    const tapPath = path.join(dir, 'song.tap');
    writeFileSync(tapPath, packPt3Tap(data, { bytes: new Uint8Array(BIN), ...META }, file.slice(0, 10)));
    const ay = mameRegs(tapPath, frame + 50, dir);
    // Lag: the logged start-up frames before row 0; the lag with the most constant-offset matches wins.
    let best = { lag: 0, share: [0, 0, 0], n: [0, 0, 0], off: [0, 0, 0] };
    for (let lag = 0; lag <= 10; lag++) {
      const res = { lag, share: [0, 0, 0], n: [0, 0, 0], off: [0, 0, 0] };
      for (let ch = 0; ch < 3; ch++) {
        const diffs = rows.flatMap((r) => {
          const f = ay[r.frame + lag];
          const s = f && r.notes[ch] !== null ? semitone(f, ch) : null;
          return s === null ? [] : [s - r.notes[ch]!];
        });
        const counts = new Map<number, number>();
        diffs.forEach((d) => counts.set(d, (counts.get(d) ?? 0) + 1));
        const [off, hits] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
        Object.assign(res, { share: res.share.with(ch, diffs.length ? hits / diffs.length : 1), n: res.n.with(ch, diffs.length), off: res.off.with(ch, off) });
      }
      if (res.share.reduce((a, b) => a + b) > best.share.reduce((a, b) => a + b)) best = res;
    }
    const pass = ay.length >= frame && best.share.every((s) => s >= 0.9) && best.n.some((n) => n > 0);
    if (!pass) failed++;
    console.log(`${pass ? '[OK]' : '[FAIL]'} ${file} frames=${ay.length}/${frame} lag=${best.lag} rows=${rows.length} notes=${best.n.join('/')} match=${best.share.map((s) => s.toFixed(2)).join('/')} offset=${best.off.join('/')}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
process.exit(failed ? 1 : 0);
