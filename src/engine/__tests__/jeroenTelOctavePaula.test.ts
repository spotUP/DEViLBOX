/**
 * Jeroen Tel octave: the grid names a note by the period Paula plays (UADE AUDxPER log, periodToNote 428 = C-2 = 25),
 * absolute pitch, on real songs: the cell's stored note plus the track list's transpose. Complements jeroenTelGridNames.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openUade } from './gridOracle';
import { paulaNotes, type LogModule } from '../../../tools/uade-audit/gridVsPaulaCore';
import { installDwNodeFetch } from '@/lib/import/__tests__/helpers/dwNodeFetch';
import { parseJeroenTelFile } from '@/lib/import/formats/JeroenTelParser';

const ROOT = join(process.cwd(), 'public/data/songs');
let restore = () => {};
let mod: LogModule;
beforeAll(async () => { restore = installDwNodeFetch(); mod = (await openUade()) as unknown as LogModule; });
afterAll(() => { restore(); try { mod._uade_wasm_cleanup(); } catch { /* ignore */ } });

async function voicesMatching(rel: string): Promise<{ matched: number; octaves: number[] }> {
  const name = rel.split('/').pop() ?? rel;
  const bytes = new Uint8Array(readFileSync(join(ROOT, rel)));
  const song = (await parseJeroenTelFile(bytes.slice().buffer as ArrayBuffer, name))!;
  expect(song).toBeTruthy();
  const order = song.songPositions?.length ? song.songPositions : song.patterns.map((_, i) => i);
  const grid: number[][] = song.patterns[0].channels.map(() => []);
  for (const p of order) song.patterns[p]?.channels.forEach((c, ch) => c.rows.forEach((r, row) => { if (r.note > 0 && r.note < 97) grid[ch].push(r.note + (song.uadePatternLayout?.playTranspose?.(p, row, ch) ?? 0)); }));
  const paula = await paulaNotes(mod, bytes, name, join(ROOT, rel, '..'), 30);
  let matched = 0;
  for (let ch = 0; ch < grid.length; ch++) {
    if (grid[ch].length < 8) continue;
    let best = 0;
    // Either side may lead by one note: the grid's first row, or the player's init period write (856 = 13 on every voice),
    // which the log sees since a load runs only one 128-frame block (ac33fe001c) before the log is switched on.
    for (let v = 0; v < 4; v++) for (const [skip, pskip] of [[0, 0], [1, 0], [0, 1]] as const) {
      const g = grid[ch].slice(skip, skip + 12), p = paula.loose[v].slice(pskip, pskip + 12);
      let k = 0; while (k < Math.min(g.length, p.length) && g[k] === p[k]) k++;
      best = Math.max(best, k);
    }
    if (best >= 6) matched++;
  }
  return { matched, octaves: grid.flat().map((n) => Math.floor((n - 1) / 12) + 1) };
}

describe('Jeroen Tel octave', { timeout: 180_000 }, () => {
  for (const rel of ['jeroen-tel/stormlord title.jt', 'jeroen-tel/insects_in_space.jt']) {
    it(`${rel}: grid notes equal the pitch Paula plays (absolute)`, async () => {
      const { matched, octaves } = await voicesMatching(rel);
      expect(matched, 'voices whose first notes equal Paula pitch exactly').toBeGreaterThanOrEqual(2);
      const mid = octaves.filter((o) => o >= 2 && o <= 5).length / octaves.length;
      expect(mid, 'most notes sit in octaves 2..5').toBeGreaterThan(0.6);
    });
  }
});
