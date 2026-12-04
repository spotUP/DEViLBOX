/**
 * Tim Follin typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): a note typed into an empty grid cell of a real .tf
 * song, with the instrument in force, is saved by the product's native export (exportNativeSong -> exportTimFollin)
 * and read back in its cell after a reload through parseTimFollinFile; every other cell reads back equal.
 * A voice stream that repeats plays the split note again, so a cell that was empty may also show the typed note
 * (timFollinEdits.ts header); no other change is allowed.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseTimFollinFile } from '@lib/import/formats/TimFollinParser';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const FILES = ['follin_smallest.tf', 'sly spy title.tf'];
const load = (b: Uint8Array, name: string) => parseTimFollinFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, name);
const rows = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => ({ ...r }))));
const save = async (s: TrackerSong) => {
  const res = await exportNativeSong(s);
  expect(res).not.toBeNull();
  expect(res!.warnings).toEqual([]);
  return res!.data as Uint8Array;
};

describe.each(FILES)('Tim Follin typed note round trip: %s', (name) => {
  const raw = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/follin-player-ii', name)));

  it('saves an unedited song to the same grid', async () => {
    const song = load(raw, name);
    expect(rows(load(await save(song), name))).toEqual(rows(song));
  });

  it('reloads a note typed in an empty cell, leaving every other cell', async () => {
    const song = load(raw, name);
    const before = rows(song);
    // an empty row right after a note of the same voice: the typed note splits the held note
    let hit: { p: number; ch: number; r: number; instrument: number } | null = null;
    before.forEach((pat, p) => pat.forEach((c, ch) => c.forEach((cell, r) => {
      if (!hit && r > 0 && cell.note === 0 && cell.instrument === 0 && c[r - 1].note > 0 && c[r - 1].instrument > 0) hit = { p, ch, r, instrument: c[r - 1].instrument };
    })));
    expect(hit).not.toBeNull();
    const t = hit!;
    const typed = { note: 40, instrument: t.instrument };
    Object.assign(song.patterns[t.p].channels[t.ch].rows[t.r], typed);

    const after = rows(load(await save(song), name));
    expect(after[t.p][t.ch][t.r]).toMatchObject(typed);
    before.forEach((pat, p) => pat.forEach((c, ch) => c.forEach((was, r) => {
      const now = after[p][ch][r];
      // a repeat of the same stream bytes shows the typed note too; nothing else may move
      if (now.note !== was.note || now.instrument !== was.instrument) {
        expect([was.note, was.instrument]).toEqual([0, 0]);
        expect([now.note, now.instrument]).toEqual([typed.note, typed.instrument]);
      } else expect(now).toEqual(was);
    })));
  });
});
