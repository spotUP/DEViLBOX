import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { furnaceToFamistudio } from '../famistudioSong';

type Model = Parameters<typeof furnaceToFamistudio>[0];
type Cell = { note: number; effects: { type: number; value: number }[] };

const load = async (): Promise<Model> => {
  const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/Future_Re-ference.fur'));
  return parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer) as Promise<Model>;
};
const dpcmRows = (m: Model, pat: number): Cell[] =>
  (m as unknown as { patterns: Map<string, { rows: Cell[] }> }).patterns.get(`0_4_${pat}`)!.rows;

describe('FamiStudio export: DPCM retrigger and release', () => {
  // Future_Re-ference DPCM pattern 31 rows 3-6: 0C01 on empty rows at speed 1. Furnace (playback.cpp 0Cxx -> NOTE_ON with
  // DIV_NOTE_NULL, nes.cpp chan 4) restarts the held sample each frame; the export re-attacks the held sample byte.
  it('re-attacks the held DPCM sample on 0Cxx rows', async () => {
    const m = await load(), plain = await load();
    for (let r = 3; r <= 6; r++) dpcmRows(plain, 31)[r].effects = [];
    expect([...furnaceToFamistudio(m, 0, 0x2000).music]).not.toEqual([...furnaceToFamistudio(plain, 0, 0x2000).music]);
  });

  // Pattern 32 row 3: note release on DPCM. nes.cpp NOTE_OFF_ENV only releases macros, the sample plays on (no stop byte).
  it('keeps the DPCM sample playing on a note release', async () => {
    const m = await load(), plain = await load();
    dpcmRows(plain, 32)[3].note = -1;
    expect([...furnaceToFamistudio(m, 0, 0x2000).music]).toEqual([...furnaceToFamistudio(plain, 0, 0x2000).music]);
  });
});
