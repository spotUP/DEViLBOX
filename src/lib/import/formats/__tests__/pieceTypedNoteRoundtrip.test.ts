/**
 * P/ECE typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): notes typed in the grid of a real .pmd song go
 * through the store's edit route (sendCellEditsToEngine -> 'piece-module' -> C++ piece_edit_cell, which writes them
 * into pieceFileData), are saved by the product's native export (exportNativeSong, piece route -> exportPiece) and
 * read back in their cells after a reload through parsePieceFile; every untouched cell reads back equal. One edit
 * changes an existing note, the other types a note into an empty cell of another part. A note byte inside a
 * called block or a repeat is one byte for every copy (piece_grid.h), so its copies read the new note too. A typed note carries no
 * instrument command (the part keeps its current one), so its instrument column stays empty.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parsePieceFile } from '@/lib/import/formats/PieceParser';
import { exportNativeSong, selectNativeExporter } from '@/lib/export/nativeExportRouter';
import { liveEditRoute, sendCellEditsToEngine } from '@/engine/replayer/liveCellEdits';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { CreatePieceEdit } from '@/engine/piece/pieceEditWasm';

const ROOT = process.cwd();
// The browser build loads the edit wasm from BASE_URL; here its fetch is answered from public/piece.
const create: CreatePieceEdit = async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    if (/piece\/PieceEdit\.wasm$/.test(String(url))) return new Response(readFileSync(join(ROOT, 'public/piece/PieceEdit.wasm')), { status: 200, headers: { 'Content-Type': 'application/wasm' } });
    throw new Error(`unexpected fetch in test: ${url}`);
  });
  return (await import('../../../../../public/piece/PieceEdit.js')).default({ locateFile: (f: string) => join(ROOT, 'public/piece', f) });
};
vi.mock('@/engine/piece/pieceEditWasm', async (orig) => {
  const real = await orig<typeof import('@/engine/piece/pieceEditWasm')>();
  return { ...real, pieceEditModule: () => create(), pieceEditCells: (b: Uint8Array, e: Parameters<typeof real.pieceEditCells>[1]) => real.pieceEditCells(b, e, create) };
});

const NAME = 'piece-ff-prelude.pmd';
const raw = new Uint8Array(readFileSync(join(ROOT, 'public/data/songs/pmd', NAME)));
const load = async (b: Uint8Array) => (await parsePieceFile(b, NAME, create))!;
const rows = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => ({ ...r }))));
const save = async (s: TrackerSong) => {
  expect(selectNativeExporter(s)?.id).toBe('piece');
  const res = await exportNativeSong(s);
  expect(res).not.toBeNull();
  expect(res!.warnings).toEqual([]);
  expect(res!.filename.endsWith('.pmd')).toBe(true);
  return res!.data;
};

describe('P/ECE typed note round trip', () => {
  it('saves an unedited song to the same grid', async () => {
    const song = await load(raw);
    expect(rows(await load(await save(song)))).toEqual(rows(song));
  });

  it('reloads a changed note and a note typed in an empty cell of another part, leaving every other cell', async () => {
    const song = await load(raw);
    expect(liveEditRoute(song).route).toBe('piece-module');
    const before = rows(song);
    const p = song.songPositions[0];
    const cells = before[p];
    let a: { ch: number; r: number } | null = null;
    cells.forEach((c, ch) => c.forEach((cell, r) => { if (!a && cell.note > 1 && cell.note < 95) a = { ch, r }; }));
    expect(a).not.toBeNull();
    const e = a!;
    let b: { ch: number; r: number } | null = null;
    cells.forEach((c, ch) => c.forEach((cell, r) => { if (!b && ch !== e.ch && cell.note === 0 && cell.instrument === 0) b = { ch, r }; }));
    expect(b).not.toBeNull();
    const f = b!;

    const typedA = cells[e.ch][e.r].note + 1;
    const edit = (ch: number, r: number, note: number) => {
      const cell = song.patterns[p].channels[ch].rows[r];
      cell.note = note;
      return { pattern: p, row: r, channel: ch, cell: { ...cell } };
    };
    await sendCellEditsToEngine(song, [edit(e.ch, e.r, typedA), edit(f.ch, f.r, 49)]); // C-4 typed in the empty cell

    const got = rows(await load(await save(song)));
    expect(got[p][e.ch][e.r].note).toBe(typedA);
    expect({ note: got[p][f.ch][f.r].note, instrument: got[p][f.ch][f.r].instrument }).toEqual({ note: 49, instrument: 0 });
    got[p][e.ch][e.r] = before[p][e.ch][e.r];
    got[p][f.ch][f.r] = before[p][f.ch][f.r];
    // The edited note byte may sit in a called block or a repeat (piece_grid.h): every copy of it reads the new note.
    const old = cells[e.ch][e.r].note;
    // Parts can call the same block, so a copy can sit in another part.
    got.forEach((pat, pi) => pat.forEach((ch, c) => ch.forEach((cell, r) => {
      if (cell.note === typedA && before[pi][c][r].note === old) got[pi][c][r] = before[pi][c][r];
    })));
    expect(got).toEqual(before);
  });
});
