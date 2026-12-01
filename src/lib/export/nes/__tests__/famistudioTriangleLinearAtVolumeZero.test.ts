import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong, type FurnaceModule } from '../../../import/formats/FurnaceSongParser';
import { convertFurnaceNoteValue } from '../../../import/formats/furnace/FurnacePatternParser';
import { furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: triangle 19xx on a row with no note at volume 0', () => {
  // Furnace nes.cpp:727-735 writes $4008 = (outVol ? linearCount : 0) for 19xx and rewrites $400B, so at volume 0 the
  // triangle stops until the next note-on writes linearCount again. The engine keeps the triangle sounding at volume 0, so
  // the converter sent the plain linear value and nes_feature_test's triangle kept playing at frames 114-116.
  /** SYNTHETIC FIXTURE (in memory): nes_feature_test.fur with every channel emptied except the triangle order 0: row 0 plays
   *  a note, row 1 has volume `vol` and 1910 and no note, row 2 plays the note again. Returns the music bytes. */
  const build = async (vol: number): Promise<number[]> => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/nes_feature_test.fur'));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    const s = m.subsongs[0], ch = 2;
    const top = [...m.patterns].filter(([k]) => k.startsWith(`0_${ch}_`)).flatMap(([, p]) => p.rows).find((c) => { const v = convertFurnaceNoteValue(c); return v >= 0 && v < 253 && c.instrument >= 0; })!;
    const empty = { ...top, note: 0, octave: 0, instrument: -1, volume: -1, effects: [] };
    const rows = [{ ...top, volume: -1, effects: [] }, { ...empty, volume: vol, effects: [{ type: 0x19, value: 0x10 }] }, { ...top, volume: -1, effects: [] }];
    const patterns: FurnaceModule['patterns'] = new Map([...m.patterns].map(([k, p]) => [k, { ...p, rows: p.rows.map((_, r) =>
      k !== `0_${ch}_${s.orders[ch][0]}` ? empty : rows[r] ?? empty) }]));
    return [...furnaceToFamistudio({ ...m, patterns }, 0, 0x2000).music];
  };
  const hex = (b: number[]): string => b.map((v) => v.toString(16).padStart(2, '0')).join(' ');

  it('silences the triangle with $80 and restores the linear value on the next note', async () => {
    // Triangle stream: <note> 60 <linear> <wait> [60 10] <note>. Volume 15 keeps 1910; volume 0 sends 60 80, then 60 10 before the note.
    expect(hex(await build(15))).toMatch(/\b(\w\w) 60 10 \w\w \1\b/);
    expect(hex(await build(0))).toMatch(/\b(\w\w) 60 80 \w\w 60 10 \1\b/);
  });
});
