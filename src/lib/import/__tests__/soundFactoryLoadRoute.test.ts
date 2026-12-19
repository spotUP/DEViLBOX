/**
 * The app's load entry point (parseModuleToSong) hands every Sound Factory song to SoundFactoryParser. Saved untouched,
 * the song is byte-identical; a note edit changes its one stored byte, also where a loop plays that byte many times.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseModuleToSong } from '@lib/import/parseModuleToSong';
import { parseSoundFactoryWithEffects } from '@lib/import/formats/SoundFactoryParser';
import { exportSoundFactory } from '@/lib/export/SoundFactoryExporter';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const DIR = resolve(process.cwd(), 'public/data/songs/soundfactory');
const FILES = readdirSync(DIR).filter((f) => /\.psf$/i.test(f));
const cells = (song: TrackerSong) => song.patterns.map((p) => p.channels.map((c) => c.rows));
const save = async (song: TrackerSong) => new Uint8Array(await (await exportSoundFactory(song)).data.arrayBuffer());

describe('Sound Factory load path reaches SoundFactoryParser', () => {
  it('finds the corpus', () => expect(FILES.length).toBe(3));

  it.each(FILES)('%s', async (name) => {
    const raw = new Uint8Array(readFileSync(resolve(DIR, name)));
    const song = await parseModuleToSong(new File([raw], name));
    const direct = parseSoundFactoryWithEffects(raw, name)!;
    expect(song.uadePatternLayout?.formatId).toBe('soundFactory');
    expect(song.uadeLoopRows).toBe(direct.song.uadeLoopRows);
    expect(cells(song)).toEqual(cells(direct.song));
    expect(Buffer.from(await save(song)).equals(Buffer.from(raw))).toBe(true);

    // Typed notes: one stored byte on one instrument shows one note, whatever transpose it is played under.
    const layout = song.uadePatternLayout!;
    const shown = new Map<string, Set<number>>(), transposes = new Map<string, Set<number>>();
    const add = (m: Map<string, Set<number>>, k: string, v: number) => m.set(k, (m.get(k) ?? new Set()).add(v));
    song.patterns.forEach((pat, p) => pat.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
      if (!cell.note) return;
      const key = `${layout.getCellFileOffset!(p, r, c)}:${cell.instrument}`;
      add(shown, key, cell.note);
      add(transposes, key, layout.playTranspose!(p, r, c));
    })));
    expect([...shown].filter(([, n]) => n.size > 1)).toEqual([]);
    const underSeveral = [...transposes.values()].filter((t) => t.size > 1).length;

    // The note heard most often: edited on every row that shares its cell, as the pattern editor does.
    expect(layout.propagateSharedCells).toBe(true);
    const places = new Map<string, Array<{ p: number; c: number; r: number }>>();
    song.patterns.forEach((pat, p) => pat.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
      if (!cell.note) return;
      const key = layout.sharedCellKey!(p, r, c);
      places.set(key, [...(places.get(key) ?? []), { p, c, r }]);
    })));
    const [, at] = [...places].reduce((a, b) => (b[1].length > a[1].length ? b : a));
    const offset = layout.getCellFileOffset!(at[0].p, at[0].r, at[0].c);
    const note = song.patterns[at[0].p].channels[at[0].c].rows[at[0].r].note + 1;
    for (const { p, c, r } of at) {
      const rows = song.patterns[p].channels[c].rows;
      rows[r] = { ...rows[r], note };
    }
    const out = await save(song);
    console.log(`${name}: byte ${offset} heard ${at.length} times; ${underSeveral} bytes under several transposes`);
    expect(Array.from(out).flatMap((b, k) => (b !== raw[k] ? [k] : []))).toEqual([offset]);
    expect(out[offset]).toBe(raw[offset] + 1);
    const again = parseSoundFactoryWithEffects(out, name)!.song;
    for (const { p, c, r } of at) expect(again.patterns[p].channels[c].rows[r].note).toBe(note);
  }, 60_000);
});
