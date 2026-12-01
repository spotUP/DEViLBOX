import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong, type FurnaceModule } from '../../../import/formats/FurnaceSongParser';
import { convertFurnaceNoteValue } from '../../../import/formats/furnace/FurnacePatternParser';
import { furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: volume column 0 on the triangle', () => {
  // nes.cpp DIV_CMD_VOLUME writes $4008 = linearCount on the triangle whatever the volume, so volume 0 keeps it sounding.
  // FamiStudio mutes the triangle at volume 0, so the converter must not emit the volume op there (nes_feature_test order 2).
  /** SYNTHETIC FIXTURE (in memory): nes_feature_test.fur with every channel emptied except channel `ch` order 0: row 0 plays a
   *  note with an instrument stripped of its volume macro, row 4 carries volume `vol` (-1 = none). Returns the music length. */
  const build = async (ch: number, vol: number): Promise<number> => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/nes_feature_test.fur'));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    const s = m.subsongs[0];
    const top = [...m.patterns].filter(([k]) => k.startsWith(`0_${ch}_`)).flatMap(([, p]) => p.rows).find((c) => { const v = convertFurnaceNoteValue(c); return v >= 0 && v < 253 && c.instrument >= 0; })!;
    const empty = { ...top, note: 0, octave: 0, instrument: -1, volume: -1, effects: [] };
    const base = m.instruments[top.instrument], a = m.instruments.length;
    const patterns: FurnaceModule['patterns'] = new Map([...m.patterns].map(([k, p]) => [k, { ...p, rows: p.rows.map((_, r) =>
      k !== `0_${ch}_${s.orders[ch][0]}` ? empty : r === 0 ? { ...top, instrument: a, volume: -1, effects: [] } : r === 4 ? { ...empty, volume: vol } : empty) }]));
    const noVolMacro = { ...base, macros: base.macros.filter((x) => x.code !== 0) };
    return furnaceToFamistudio({ ...m, patterns, instruments: [...m.instruments, noVolMacro] }, 0, 0x2000).music.length;
  };

  it('emits no volume op for triangle volume 0, like Furnace', async () => {
    expect(await build(2, 0)).toBe(await build(2, -1));
  });

  it('still emits the volume op for pulse volume 0', async () => {
    expect(await build(0, 0)).toBeGreaterThan(await build(0, -1));
  });
});
