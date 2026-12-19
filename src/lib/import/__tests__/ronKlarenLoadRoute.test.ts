/**
 * The app's load entry point (parseModuleToSong) hands every Ron Klaren song, `<name>.rk` and `rk.<name>`, to
 * RonKlarenParser: the same grid, never a UADE scan grid. Saved
 * untouched, the song is byte-identical.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseModuleToSong } from '@lib/import/parseModuleToSong';
import { detectFormatFromContent } from '@lib/import/FormatRegistry';
import { parseRonKlarenFile } from '@lib/import/formats/RonKlarenParser';
import { exportRonKlaren } from '@/lib/export/RonKlarenExporter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { isPitchedNote } from '@/lib/tracker/noteValue';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const DIR = resolve(process.cwd(), 'public/data/songs/ron-klaren');
const FILES = readdirSync(DIR).filter((f) => /\.rk$|^rk\./i.test(f));
const cells = (song: TrackerSong) => song.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => [r.note, r.instrument, r.effTyp, r.eff, r.effTyp2, r.eff2])));

describe('Ron Klaren load path reaches RonKlarenParser', () => {
  it('finds the corpus', () => expect(FILES.length).toBe(3));

  it.each(FILES)('%s', async (name) => {
    const raw = new Uint8Array(readFileSync(resolve(DIR, name)));
    expect(detectFormatFromContent(name, raw)?.key).toBe('ronKlaren');
    const song = await parseModuleToSong(new File([raw], name));
    const direct = parseRonKlarenFile(raw, name)!;
    expect(song.gridUnmatchedReason).toBeUndefined();
    expect(song.uadePatternLayout?.formatId).toBe('ronKlaren');
    expect(cells(song)).toEqual(cells(direct));

    expect(Array.from((await exportRonKlaren(song)).data)).toEqual(Array.from(raw));

    // The lowest note of the song, one semitone up: one byte of the file changes, by one, and the note shows on reload.
    const layout = song.uadePatternLayout!;
    const placed = song.patterns.flatMap((p, pi) => p.channels.flatMap((c, ch) => c.rows.flatMap((cell, row) => (isPitchedNote(cell.note) && layout.getCellFileOffset!(pi, row, ch) >= 0 ? [{ pi, ch, row, cell }] : []))));
    expect(placed.length).toBeGreaterThan(100);
    const low = placed.reduce((a, b) => (b.cell.note < a.cell.note ? b : a));
    const at = layout.getCellFileOffset!(low.pi, low.row, low.ch);
    setGridBaseline(baselineOf(song.patterns));
    const edited = low.cell.note + 1;
    song.patterns[low.pi].channels[low.ch].rows[low.row] = { ...low.cell, note: edited };
    const out = new Uint8Array((await exportRonKlaren(song)).data);
    setGridBaseline(null);
    expect(Array.from(out).flatMap((b, k) => (b !== raw[k] ? [k] : []))).toEqual([at]);
    expect(out[at]).toBe(raw[at] + 1);
    expect(parseRonKlarenFile(out, name)!.patterns[low.pi].channels[low.ch].rows[low.row].note).toBe(edited);
  }, 60_000);
});
