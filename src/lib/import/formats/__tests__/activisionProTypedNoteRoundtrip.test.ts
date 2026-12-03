/**
 * Activision Pro typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): a note typed in the grid is written by the
 * exporter and reads back in its cell, an unedited save is byte-exact, and every other cell reads back equal except
 * the other plays of the same track event (the grid is the replayer's walk, so a repeated track shows one event on
 * several rows; the module holds it once).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseActivisionProFile } from '@/lib/import/formats/ActivisionProParser';
import { decodeAndWalk, AVP_ROWS_PER_PATTERN } from '@/lib/import/formats/activisionProGrid';
import { exportActivisionPro } from '@/lib/export/ActivisionProExporter';

const raw = new Uint8Array(readFileSync('public/data/songs/activision-pro/gettysburg.avp'));
const load = (b: Uint8Array) => parseActivisionProFile(b, 'gettysburg.avp')!;
const save = async (s: ReturnType<typeof load>) => new Uint8Array(await (await exportActivisionPro(s)).data.arrayBuffer());
const rows = (s: ReturnType<typeof load>) => s.patterns.map((p) => p.channels.map((c) => c.rows));

describe('Activision Pro typed note round trip', () => {
  it('saves an unedited song byte-exact', async () => {
    expect(await save(load(raw))).toEqual(raw);
  });

  it('reloads a typed note in its cell and leaves every other cell', async () => {
    const song = load(raw);
    const before = structuredClone(rows(song));
    let at: { p: number; ch: number; r: number } | null = null;
    song.patterns.forEach((pat, p) => pat.channels.forEach((c, ch) => c.rows.forEach((cell, r) => {
      if (!at && cell.note > 0 && cell.note !== 97 && cell.note !== 25) at = { p, ch, r };
    })));
    const e = at!;
    expect(e).not.toBeNull();
    song.patterns[e.p].channels[e.ch].rows[e.r].note = 25; // typed C-2 (period 428 class)
    const out = await save(song);
    const back = load(out);
    const got = rows(back);
    expect(got[e.p][e.ch][e.r].note).toBe(25);

    // Other plays of the edited event follow it; every other cell is untouched.
    const walk = decodeAndWalk(raw)!;
    const src = walk.starts[e.ch][e.p * AVP_ROWS_PER_PATTERN + e.r]!;
    walk.starts.forEach((voice, ch) => voice.forEach((s, step) => {
      if (s && s.track === src.track && s.eventIndex === src.eventIndex) {
        const p = Math.floor(step / AVP_ROWS_PER_PATTERN), r = step % AVP_ROWS_PER_PATTERN;
        got[p][ch][r].note = before[p][ch][r].note;
      }
    }));
    expect(got).toEqual(before);
  });
});
