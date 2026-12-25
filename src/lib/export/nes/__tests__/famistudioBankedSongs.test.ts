import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { buildFamistudioRom, famistudioPlayerName, furnaceToFamistudio, type FamistudioMeta } from '../famistudioSong';
import { buildNsfe } from '../nsfe';

const root = path.resolve(import.meta.dirname, '../../../../..');

/** REAL SONGS over the 16 KB music area: The Emptyness 23,344 bytes, delarosamazapan 16,564 bytes and 8 KB+ of samples.
 *  Both were refused before the MMC5 and VRC7 players had stream banks. `reg` = the board's PRG register of $A000. */
describe('FamiStudio export: songs over 16 KB on MMC5 and VRC7', () => {
  it.each([
    ['public/data/songs/furnace/blank/The Emptyness.fur', 'player-mmc5w', 5, [0x8d, 0x15, 0x51]],
    ['third-party/furnace-master/demos/nes/delarosamazapan.fur', 'player-vrc7w', 85, [0x8d, 0x10, 0x80]],
  ])('exports %s as a cartridge and as NSFe', async (file, name, mapper, reg) => {
    const fur = readFileSync(path.join(root, file));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    const song = furnaceToFamistudio(m, 0, 0x2000);
    expect(famistudioPlayerName(song)).toBe(name);
    expect(song.lossy.some((l) => l.startsWith('DPCM samples past'))).toBe(false); // no sample dropped to fit
    const meta = JSON.parse(readFileSync(path.join(root, `public/nes/famistudio/${name}.json`), 'utf8')) as FamistudioMeta;
    const rom = buildFamistudioRom(readFileSync(path.join(root, `public/nes/famistudio/${name}.nes`)), meta, song);
    expect((rom[6] >> 4) | (rom[7] & 0xf0)).toBe(mapper);
    expect(rom.length).toBe(16 + 8 * 0x4000 + 0x2000);
    // Every stream is song data in one 8 KB bank (or in the fixed window), and the player's table names that bank.
    expect(song.banks!.length).toBeGreaterThan(1);
    song.banks!.forEach((b, k) => {
      expect(b.length).toBeLessThanOrEqual(0x2000);
      expect(Buffer.compare(rom.subarray(16 + k * 0x2000, 16 + k * 0x2000 + b.length), b)).toBe(0);
    });
    const table = meta.prgOffset + meta.bankAddr! - 0x8000;
    expect([...rom.subarray(table, table + song.chnBank!.length)]).toEqual(song.chnBank);
    expect(Buffer.from(rom.subarray(table, table + 64)).includes(Buffer.from(reg))).toBe(true); // the callback behind the table writes the board's register
    expect(Buffer.from(buildNsfe(rom, meta, song, { title: 'T' }).subarray(0, 4)).toString()).toBe('NSFE');
  });
});
