// Per-tick proof of the Special FX ST Atari export: every song of every corpus .doda, original replay at its game
// address against the exported .prg at another address, YM write by YM write (tick.c, Musashi 68000, silent).
// Usage: nice -n 19 npx tsx --tsconfig tsconfig.app.json tools/special-fx-st-check/check.mts [--only <substr>] [--failed] [--ticks <n>]
// Results: test-data/special-fx-st-tick-check.json, one row per song, written as each song completes.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { findSpecialFxStEntries, findSpecialFxStMusicEnable, packSpecialFxStPrg, specialFxStCommandTableRepair } from '../../src/lib/export/atari/specialFxStPrg';
import { RUNNER_LENGTH } from '../../src/lib/export/atari/sndhPrg';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(HERE, '../..');
const MUSASHI = path.join(ROOT, 'third-party/musashi');
const SONGS = path.join(ROOT, 'public/data/songs/special-fx-st');
const RESULTS = path.join(ROOT, 'test-data/special-fx-st-tick-check.json');
const args = process.argv.slice(2);
const opt = (n: string): string | undefined => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const only = opt('--only');
const ticks = Number(opt('--ticks') ?? 6000); // two minutes

const tmp = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), 'sfxst-'));
try {
  const cc = (...a: string[]) => execFileSync('cc', a, { stdio: 'inherit' });
  mkdirSync(path.join(tmp, 'gen'));
  cc('-w', '-o', path.join(tmp, 'make'), path.join(MUSASHI, 'm68kmake.c'));
  execFileSync(path.join(tmp, 'make'), [path.join(tmp, 'gen'), path.join(MUSASHI, 'm68k_in.c')], { stdio: 'ignore' });
  const bin = path.join(tmp, 'tick');
  cc('-O2', '-w', `-I${MUSASHI}`, `-I${tmp}/gen`, '-o', bin, path.join(HERE, 'tick.c'), path.join(MUSASHI, 'm68kcpu.c'),
    path.join(tmp, 'gen/m68kops.c'), path.join(MUSASHI, 'softfloat/softfloat.c'), '-lm');

  const results: Record<string, { pass: boolean } & Record<string, unknown>> = existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS, 'utf8')) : {};
  const files = (readdirSync(SONGS, { recursive: true }) as string[]).filter((f) => f.endsWith('.doda') && (!only || f.includes(only))).sort();
  let pass = 0, fail = 0;
  for (const f of files) {
    const src = path.join(SONGS, f);
    const doda = new Uint8Array(readFileSync(src));
    const at = findSpecialFxStEntries(doda);
    for (let s = 0; s < (at?.songs ?? 1); s++) {
      const key = `${f} #${s + 1}`;
      if (args.includes('--failed') && results[key]?.pass !== false) continue;
      let row: { pass: boolean } & Record<string, unknown>;
      if (!at) row = { pass: false, error: 'entries not found' };
      else {
        const prg = path.join(tmp, 'song.prg');
        writeFileSync(prg, packSpecialFxStPrg(doda, s));
        // battlecommand cannot run as ripped (specialFxStCommandTableRepair): its reference gets the same table repair.
        const table = specialFxStCommandTableRepair(doda);
        const original = path.join(tmp, 'original.doda');
        const bytes = doda.slice();
        for (const o of table.entries) bytes[o + 1] += table.by;
        writeFileSync(original, bytes);
        const r = spawnSync(bin, [original, at.gameBase, at.init, at.play, at.exit, findSpecialFxStMusicEnable(doda, at.gameBase), at.a6Relative ? 1 : 0,
          prg, RUNNER_LENGTH, s + 1, ticks].map(String), { encoding: 'utf8' });
        row = r.stdout.startsWith('{') ? { pass: r.status === 0, ticks, ...JSON.parse(r.stdout), ...(r.stderr ? { diff: r.stderr.trim() } : {}), ...(table.by ? { repairedTableEntries: table.entries.length } : {}) } : { pass: false, error: r.stderr.trim() || `signal ${r.signal}` };
      }
      results[key] = row;
      writeFileSync(RESULTS, JSON.stringify(results, null, 1) + '\n');
      if (row.pass) pass++; else fail++;
      console.log(row.pass ? '[OK]' : '[ERROR]', key, JSON.stringify(row));
    }
  }
  console.log(`${pass} pass, ${fail} fail`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
