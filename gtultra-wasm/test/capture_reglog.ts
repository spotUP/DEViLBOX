// Captures the SID register log of a GoatTracker song from the GTUltra WASM: one line per changed register per
// 50 Hz tick, "tick chip reg value". The DevilSID identity harness (devilsid_identity_test.c) replays it.
// Usage: npx tsx gtultra-wasm/test/capture_reglog.ts <song.sng> <out.reglog> [ticks]
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

const [songPath, outPath, ticksArg] = process.argv.slice(2);
if (!songPath || !outPath) throw new Error('usage: capture_reglog.ts <song.sng> <out.reglog> [ticks]');
const TICKS = Number(ticksArg ?? 3000), SR = 48000, TICK = SR / 50, NREGS = 25;
const DIR = join(import.meta.dirname, '../../public/gtultra');

const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
const create = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
const m = await create({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
const c = m.cwrap.bind(m);
c('gt_init', null, ['number', 'number'])(SR, 1);
const song = readFileSync(songPath);
const buf = m._malloc(song.length);
m.HEAPU8.set(song, buf);
if (c('gt_load_sng', 'number', ['number', 'number'])(buf, song.length) !== 1) throw new Error(`cannot load ${songPath}`);
c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0);
const L = m._malloc(TICK * 4), R = m._malloc(TICK * 4);
const render = c('gt_render_audio', null, ['number', 'number', 'number']);
const regs = c('gt_get_sid_registers', 'number', ['number']);
const last = [new Array<number>(NREGS).fill(-1), new Array<number>(NREGS).fill(-1)];
const lines: string[] = [];
for (let t = 0; t < TICKS; t++) {
  render(L, R, TICK);
  for (let chip = 0; chip < 2; chip++) {
    const p = regs(chip);
    for (let r = 0; r < NREGS; r++) {
      const v = m.HEAPU8[p + r];
      if (v !== last[chip][r]) { last[chip][r] = v; lines.push(`${t} ${chip} ${r} ${v}`); }
    }
  }
}
writeFileSync(outPath, `${lines.join('\n')}\n`);
console.log(`[OK] ${lines.length} register changes over ${TICKS} ticks -> ${outPath}`);
