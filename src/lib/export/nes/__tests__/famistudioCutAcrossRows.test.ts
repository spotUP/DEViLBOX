import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong, type FurnaceModule } from '../../../import/formats/FurnaceSongParser';
import { convertFurnaceNoteValue } from '../../../import/formats/furnace/FurnacePatternParser';
import { furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: ECxx note cut that lands past its own row', () => {
  // Furnace arms chan.cut on ECxx and counts it down every tick across row boundaries (playback.cpp:1524-1536, 2562-2563);
  // with delayBehavior 2 a cut longer than the row still fires. The converter dropped it, so Future_Re-ference's triangle
  // (EC03 at 1.5 frames per row) kept sounding where Furnace was silent. Strict delayBehavior drops it, like Furnace.
  /** SYNTHETIC FIXTURE (in memory): nes_feature_test.fur with every channel emptied except the triangle order 0: row 0 plays
   *  a note with effect EC `cut` (0 = no effect). Returns the music length. */
  const build = async (cut: number, delayBehavior: number): Promise<number> => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/nes_feature_test.fur'));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    const s = m.subsongs[0], ch = 2;
    const top = [...m.patterns].filter(([k]) => k.startsWith(`0_${ch}_`)).flatMap(([, p]) => p.rows).find((c) => { const v = convertFurnaceNoteValue(c); return v >= 0 && v < 253 && c.instrument >= 0; })!;
    const empty = { ...top, note: 0, octave: 0, instrument: -1, volume: -1, effects: [] };
    const patterns: FurnaceModule['patterns'] = new Map([...m.patterns].map(([k, p]) => [k, { ...p, rows: p.rows.map((_, r) =>
      k !== `0_${ch}_${s.orders[ch][0]}` ? empty : r === 0 ? { ...top, volume: -1, effects: cut ? [{ type: 0xec, value: cut }] : [] } : empty) }]));
    return furnaceToFamistudio({ ...m, patterns, compatFlags: { ...m.compatFlags, delayBehavior } }, 0, 0x2000).music.length;
  };

  it('sends a cut longer than its row on a later row with lax delayBehavior', async () => {
    expect(await build(0x10, 2)).toBeGreaterThan(await build(0, 2));
  });

  it('drops a cut longer than its row with strict delayBehavior', async () => {
    expect(await build(0x10, 1)).toBe(await build(0, 1));
  });
});
