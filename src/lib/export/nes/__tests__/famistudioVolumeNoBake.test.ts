import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong, type FurnaceModule } from '../../../import/formats/FurnaceSongParser';
import { convertFurnaceNoteValue } from '../../../import/formats/furnace/FurnacePatternParser';
import { furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: channel volume under a volume macro (linear floor scaling)', () => {
  // The floored volume table plays floor(c * e / 15) = Furnace's VOL_SCALE_LINEAR_BROKEN, so a volume 14 note keeps the raw
  // macro envelope and sends channel volume 14. Baking 14 into the envelope capped a later volume 15 row at the baked 14
  // (infinity.fur order 6 row 60 pulse 2: Furnace 13, ROM 12 on 125 frames).
  /** SYNTHETIC FIXTURE (in memory): nes_feature_test.fur with every channel emptied except pulse 1 order 0: row 0 plays a
   *  note with volume `v0` on an instrument that has a volume macro, row 8 a second note with volume 15. Returns envelope bytes. */
  const envBytes = async (v0: number): Promise<number> => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/nes_feature_test.fur'));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    const s = m.subsongs[0];
    const top = [...m.patterns].filter(([k]) => k.startsWith('0_0_')).flatMap(([, p]) => p.rows).find((c) => { const v = convertFurnaceNoteValue(c); return v >= 0 && v < 253 && c.instrument >= 0; })!;
    const volMacro = m.instruments.flatMap((i) => i.macros).find((x) => x.code === 0 && x.length > 0)!;
    const base = m.instruments[top.instrument], a = m.instruments.length;
    const ins = { ...base, macros: [volMacro] };
    const empty = { ...top, note: 0, octave: 0, instrument: -1, volume: -1, effects: [] };
    const patterns: FurnaceModule['patterns'] = new Map([...m.patterns].map(([k, p]) => [k, { ...p, rows: p.rows.map((_, r) =>
      k !== `0_0_${s.orders[0][0]}` ? empty : r === 0 ? { ...top, instrument: a, volume: v0, effects: [] } : r === 8 ? { ...top, instrument: a, volume: 15, effects: [] } : empty) }]));
    return furnaceToFamistudio({ ...m, patterns, instruments: [...m.instruments, ins] }, 0, 0x2000).sizes.envelopes;
  };

  it('a volume 14 note shares the raw macro envelope with a volume 15 note (no baked copy)', async () => {
    expect(await envBytes(14)).toBe(await envBytes(15));
  });
});
