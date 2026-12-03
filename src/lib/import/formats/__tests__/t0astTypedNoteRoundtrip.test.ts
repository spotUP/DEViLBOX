/**
 * T0AST typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): notes typed in the grid of a real .t0ast song are
 * saved by the product's native export (exportNativeSong, t0ast route -> exportT0ast -> t0ast_export_*) and read
 * back in their cells after a reload through parseT0astFile; every untouched cell reads back equal. One edit changes
 * an existing note, the other types a note into an empty cell of another channel. T0AST has no instrument column
 * (the channel is the instrument), so the grid's instrument stays 0.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseT0astFile } from '@/lib/import/formats/T0astParser';
import { exportNativeSong, selectNativeExporter } from '@/lib/export/nativeExportRouter';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { CreateT0astEdit } from '@/engine/t0ast/t0astEditWasm';

const ROOT = process.cwd();
// The browser build loads the edit wasm from BASE_URL; here it is loaded from public/t0ast on disk.
const create: CreateT0astEdit = async () =>
  (await import('../../../../../public/t0ast/T0astEdit.js')).default({ locateFile: (f: string) => join(ROOT, 'public/t0ast', f) });
vi.mock('@/engine/t0ast/t0astEditWasm', async (orig) => {
  const real = await orig<typeof import('@/engine/t0ast/t0astEditWasm')>();
  return { ...real, t0astEditModule: (c?: CreateT0astEdit) => real.t0astEditModule(c ?? create) };
});

const NAME = 'BeRo - popcorn.t0ast';
const raw = new Uint8Array(readFileSync(join(ROOT, 'public/data/songs/t0ast', NAME)));
const load = async (b: Uint8Array) => (await parseT0astFile(b, NAME, create))!;
const rows = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => ({ ...r }))));
const save = async (s: TrackerSong) => {
  expect(selectNativeExporter(s)?.id).toBe('t0ast');
  const res = await exportNativeSong(s);
  expect(res).not.toBeNull();
  expect(res!.warnings).toEqual([]);
  expect(res!.filename.endsWith('.t0ast')).toBe(true);
  return res!.data;
};

describe('T0AST typed note round trip', () => {
  it('saves an unedited song to the same grid', async () => {
    const song = await load(raw);
    expect(rows(await load(await save(song)))).toEqual(rows(song));
  });

  it('reloads a changed note and a note typed in an empty cell of another channel, leaving every other cell', async () => {
    const song = await load(raw);
    const before = rows(song);
    const p = song.songPositions[0];
    const cells = before[p];
    let a: { ch: number; r: number } | null = null;
    cells.forEach((c, ch) => c.forEach((cell, r) => { if (!a && cell.note > 1 && cell.note < 95) a = { ch, r }; }));
    expect(a).not.toBeNull();
    const e = a!;
    let b: { ch: number; r: number } | null = null;
    cells.forEach((c, ch) => c.forEach((cell, r) => { if (!b && ch !== e.ch && cell.note === 0) b = { ch, r }; }));
    expect(b).not.toBeNull();
    const f = b!;

    const typedA = cells[e.ch][e.r].note + 1;
    song.patterns[p].channels[e.ch].rows[e.r].note = typedA;
    song.patterns[p].channels[f.ch].rows[f.r].note = 49; // C-4

    const got = rows(await load(await save(song)));
    expect(got[p][e.ch][e.r].note).toBe(typedA);
    expect(got[p][f.ch][f.r].note).toBe(49);
    got[p][e.ch][e.r] = before[p][e.ch][e.r];
    got[p][f.ch][f.r] = before[p][f.ch][f.r];
    expect(got).toEqual(before);
  });
});
