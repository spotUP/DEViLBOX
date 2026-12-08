import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { buildFamistudioRom, famistudioPlayerName, furnaceToFamistudio, type FamistudioMeta } from '../famistudioSong';

const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const floorTable = Array.from({ length: 256 }, (_, i) => Math.floor(((i >> 4) * (i & 15)) / 15));
const indexOfTable = (rom: Uint8Array, t: number[]): number => {
  for (let i = 0; i + 256 <= rom.length; i++) if (t.every((b, k) => rom[i + k] === b)) return i;
  return -1;
};

describe('FamiStudio export: 2A03 volume table follows the song volume scaling', () => {
  // carve_your_own_path (2A03 + N163) has compat newVolumeScaling off: Furnace nes.cpp scales the 2A03 channels
  // subtractively (max(0, v + L - 15)) while n163.cpp floors. The player's 2A03 copy of the volume table is rewritten
  // to the subtractive table and the N163 table stays floor (checker: carve pulse 2 frames 10052-10078 had 14 bad frames).
  it('carve_your_own_path ROM holds the floor table followed by the subtractive 2A03 table', async () => {
    const fur = readFileSync(path.join(ROOT, 'public/data/songs/furnace/nes/carve_your_own_path.fur'));
    const song = furnaceToFamistudio(await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer), 0, 0x2000);
    expect(song.volScaling).toEqual({ newVolumeScaling: false, ceilVolumeScaling: false });
    const name = famistudioPlayerName(song);
    const player = readFileSync(path.join(ROOT, `public/nes/famistudio/${name}.nes`));
    const meta = JSON.parse(readFileSync(path.join(ROOT, `public/nes/famistudio/${name}.json`), 'utf8')) as FamistudioMeta;
    const rom = buildFamistudioRom(player, meta, song);
    const at = indexOfTable(rom, floorTable);
    expect(at).toBeGreaterThan(0);
    const sub = Array.from({ length: 256 }, (_, i) => Math.max(0, (i >> 4) + (i & 15) - 15));
    expect(Array.from(rom.subarray(at + 256, at + 512))).toEqual(sub);
  }, 300_000);
});
