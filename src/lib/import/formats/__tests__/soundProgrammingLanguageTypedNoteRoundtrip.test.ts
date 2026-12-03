/**
 * Sound Programming Language typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): notes typed in the grid of a real
 * .spl song are saved by the product's native export (exportNativeSong, layout route -> exportSoundProgrammingLanguage ->
 * applySplGridEdits) and read back in their cells after a reload through parseSoundProgrammingLanguageFile.
 * One edit changes an existing note, the other types a note into an empty row a held note covers (the exporter splits
 * that note). A stream is shared by every place that plays it, so a column that plays an edited stream may show the
 * edit too; every other column reads back equal.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseSoundProgrammingLanguageFile } from '@lib/import/formats/SoundProgrammingLanguageParser';
import { buildSplGrid } from '@lib/import/formats/soundProgrammingLanguageGrid';
import { exportNativeSong, selectNativeExporter } from '@/lib/export/nativeExportRouter';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const NAME = 'boulderdash.spl';
const raw = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/sound-programming-language', NAME)));
const grid = buildSplGrid(raw);
// The product sets the grid baseline when a song loads; the exporter writes the cells that differ from it.
const load = (b: Uint8Array) => { const s = parseSoundProgrammingLanguageFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, NAME); setGridBaseline(baselineOf(s.patterns)); return s; };
const rows = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => ({ ...r }))));
const save = async (s: TrackerSong) => {
  expect(selectNativeExporter(s)?.id).toBe('layoutExporter');
  const res = await exportNativeSong(s);
  expect(res).not.toBeNull();
  return res!;
};
type At = { p: number; ch: number; r: number };
/** The streams a pattern column plays. */
const streamsOf = (p: number, ch: number): Set<number> => {
  if (typeof grid === 'string') return new Set();
  const out = new Set<number>([grid.streamAtStart[p]?.[ch] ?? -1]);
  for (const s of grid.rowSources[p]?.[ch] ?? []) if (s) out.add(s.stream);
  return out;
};
const streamAt = (a: At): number => (typeof grid === 'string' ? -1 : grid.rowSources[a.p]?.[a.ch]?.[a.r]?.stream ?? -1);

describe('Sound Programming Language typed note round trip', () => {
  it('decodes the song', () => expect(typeof grid).not.toBe('string'));

  it('saves an unedited song byte-exact and to the same grid', async () => {
    const song = load(raw);
    const res = await save(song);
    expect(res.warnings).toEqual([]);
    expect(Array.from(res.data)).toEqual(Array.from(raw));
    expect(rows(load(res.data))).toEqual(rows(song));
  });

  it('reloads a changed note and a note typed in an empty held row, leaving every column that plays no edited stream', async () => {
    const before = rows(load(raw));
    let a: At | null = null;
    before.forEach((pat, p) => pat.forEach((c, ch) => c.forEach((cell, r) => { if (!a && streamAt({ p, ch, r }) >= 0 && cell.note > 1 && cell.note < 95 && cell.instrument > 0) a = { p, ch, r }; })));
    expect(a).not.toBeNull();
    const e: At = a!;
    const typedA = before[e.p][e.ch][e.r].note + 1;
    // An empty row under a held note of another voice: typed with the note above it +2 and the instrument in force.
    const candidates: Array<At & { note: number; instrument: number }> = [];
    before.forEach((pat, p) => pat.forEach((c, ch) => {
      if (ch === e.ch) return;
      let held: { note: number; instrument: number } | null = null;
      c.forEach((cell, r) => {
        if (cell.note > 0) { held = cell.note < 95 ? { note: cell.note, instrument: cell.instrument } : null; return; }
        if (held && cell.instrument === 0) candidates.push({ p, ch, r, note: held.note + 2, instrument: held.instrument });
      });
    }));
    expect(candidates.length).toBeGreaterThan(0);

    const refusals: string[] = [];
    for (const f of candidates.slice(0, 64)) {
      const song = load(raw);
      song.patterns[e.p].channels[e.ch].rows[e.r].note = typedA;
      Object.assign(song.patterns[f.p].channels[f.ch].rows[f.r], { note: f.note, instrument: f.instrument });
      const res = await save(song);
      if (res.warnings.length > 0) { refusals.push(res.warnings.join(' | ')); continue; }
      const back = rows(load(res.data));
      expect(back[e.p][e.ch][e.r].note).toBe(typedA);
      expect(back[f.p][f.ch][f.r]).toMatchObject({ note: f.note, instrument: f.instrument });
      const edited = new Set([streamAt(e), (typeof grid === 'string' ? -1 : grid.rowSources[f.p][f.ch].slice(0, f.r).reduce((s, x) => (x ? x.stream : s), grid.streamAtStart[f.p][f.ch]))]);
      const expected = rows(song);
      back.forEach((pat, p) => pat.forEach((c, ch) => {
        if ([...streamsOf(p, ch)].some((s) => edited.has(s))) return;
        expect(c, `pattern ${p} voice ${ch + 1}`).toEqual(expected[p][ch]);
      }));
      return;
    }
    throw new Error(`every typed empty row was refused: ${refusals.slice(0, 3).join(' || ')}`);
  });
});
