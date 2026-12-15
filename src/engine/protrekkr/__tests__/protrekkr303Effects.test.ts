/**
 * ProTrekkr 303 commands on the 303 channels: the channel mirrors the unit's track commands (31-42), and an edit there
 * (effect column or DB303 cutoff / resonance / env mod column) is written into the track cell, byte-exact in the .ptk.
 * Real song: protrekkr-2/unit5 (303s units test).ptk.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackerCell } from '@/types';
import { parseProTrekkrFile } from '@/lib/import/formats/ProTrekkrParser';
import { buildProTrekkrFile } from '@/lib/export/ProTrekkrExporter';
import { openProTrekkrSong } from '@/engine/protrekkr/protrekkrGridWasm';
import { mirrorPtk303Effects, ptk303EffectWrites, readPtk303File, simulatePtk303 } from '../protrekkr303Projection';

const FILE = 'protrekkr-2/unit5 (303s units test).ptk';
const bytesOf = () => new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs', FILE)));
const bufferOf = () => { const b = bytesOf(); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const FX = 34; // effect bytes start after 16 note pairs, volume and panning

async function setup() {
  const song = await parseProTrekkrFile(bufferOf(), FILE);
  const m = await openProTrekkrSong(bytesOf());
  const tracks = m._ptk_tracks();
  const cols = Array.from({ length: tracks }, (_, t) => Math.max(1, m._ptk_effect_columns(t)));
  const { steps, home, used } = simulatePtk303(song.patterns, song.songPositions, tracks, readPtk303File(m));
  const u = used[0] ? 0 : 1;
  // A row with a home track the unit plays no step on (effect edits must work there); else any row with a home track.
  const free = (p: number, r: number, t: number) => {
    const c = song.patterns[p].channels[t].rows[r];
    return [[c.effTyp, c.eff], [c.effTyp2, c.eff2], [c.effTyp3, c.eff3], [c.effTyp4, c.eff4]].slice(0, cols[t]).some(([a, b]) => !a && !b);
  };
  const pick = (noStep: boolean) => [...home].flatMap(([p, h]) =>
    h[u].map((t, r) => ({ p, r, ok: t >= 0 && (!noStep || !steps.get(p)![u][r]) && free(p, r, t) })).filter((x) => x.ok));
  const { p, r } = pick(true)[0] ?? pick(false)[0];
  const row = (): TrackerCell[] => song.patterns[p].channels.slice(0, tracks).map((c) => c.rows[r]);
  return { song, tracks, cols, u, p, r, row, homeTrack: home.get(p)![u][r] };
}

describe('ProTrekkr 303 commands on the 303 channels', () => {
  it('exports an unedited song with byte-identical track cells and 303 data', async () => {
    const song = await parseProTrekkrFile(bufferOf(), FILE);
    const a = await openProTrekkrSong(bytesOf());
    const b = await openProTrekkrSong(await buildProTrekkrFile(song));
    const cells = (m: typeof a) => song.patterns.flatMap((pat, p) => pat.channels.slice(0, m._ptk_tracks()).flatMap((_, t) =>
      pat.channels[t].rows.flatMap((_, r) => { const at = m._ptk_cell(p, r, t); return Array.from(m.HEAPU8.subarray(at, at + 42)); })));
    expect(cells(b)).toEqual(cells(a));
    expect(readPtk303File(b)).toEqual(readPtk303File(a));
  });

  it('writes a cutoff typed on the 303 channel into the home track cell, byte-exact, and edits it in place', async () => {
    const { song, cols, u, p, r, row, homeTrack } = await setup();
    const before = mirrorPtk303Effects(row(), u).cell;
    const res = ptk303EffectWrites(row(), cols, u, homeTrack, before, { ...before, cutoff: 0x40 });
    if ('error' in res) throw new Error(res.error);
    for (const w of res.writes) song.patterns[p].channels[w.track].rows[r] = w.cell;
    // The mirror now shows it in the effect column and the cutoff column.
    const shown = mirrorPtk303Effects(row(), u).cell;
    expect(shown.cutoff).toBe(0x40);
    expect([shown.effTyp, shown.effTyp2, shown.effTyp3, shown.effTyp4]).toContain(0x33 + u);

    let m = await openProTrekkrSong(await buildProTrekkrFile(song));
    let at = m._ptk_cell(p, r, homeTrack);
    let fx = Array.from(m.HEAPU8.slice(at + FX, at + FX + cols[homeTrack] * 2));
    const slot = fx.findIndex((v, i) => i % 2 === 0 && v === 0x33 + u);
    expect(slot).toBeGreaterThanOrEqual(0);
    expect(fx[slot + 1]).toBe(0x40);

    // Change the value in the effect column: the same track slot is rewritten, nothing else added.
    const k = [shown.effTyp, shown.effTyp2, shown.effTyp3, shown.effTyp4].indexOf(0x33 + u);
    const key = (['eff', 'eff2', 'eff3', 'eff4'] as const)[k];
    const res2 = ptk303EffectWrites(row(), cols, u, homeTrack, shown, { ...shown, [key]: 0x7f, cutoff: 0x7f });
    if ('error' in res2) throw new Error(res2.error);
    for (const w of res2.writes) song.patterns[p].channels[w.track].rows[r] = w.cell;
    m = await openProTrekkrSong(await buildProTrekkrFile(song));
    at = m._ptk_cell(p, r, homeTrack);
    fx = Array.from(m.HEAPU8.slice(at + FX, at + FX + cols[homeTrack] * 2));
    expect(fx[slot]).toBe(0x33 + u);
    expect(fx[slot + 1]).toBe(0x7f);
    expect(fx.filter((v, i) => i % 2 === 0 && v === 0x33 + u)).toHaveLength(1);
  });

  it('refuses a new command when the home track has no free effect slot, and a foreign command', async () => {
    const { cols, u, row, homeTrack } = await setup();
    const full = row().map((c, t) => t === homeTrack
      ? { ...c, effTyp: 0x0c, eff: 1, effTyp2: 0x0c, eff2: 1, effTyp3: 0x0c, eff3: 1, effTyp4: 0x0c, eff4: 1 } : c);
    const before = mirrorPtk303Effects(full, u).cell;
    expect('error' in ptk303EffectWrites(full, cols, u, homeTrack, before, { ...before, resonance: 9 })).toBe(true);
    const plain = mirrorPtk303Effects(row(), u).cell;
    expect('error' in ptk303EffectWrites(row(), cols, u, homeTrack, plain, { ...plain, effTyp: 0x0c, eff: 1 })).toBe(true);
  });
});
