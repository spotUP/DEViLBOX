import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { buildFamistudioRom, furnaceToFamistudio, type FamistudioMeta } from '../famistudioSong';

const root = path.resolve(import.meta.dirname, '../../../../..');

describe('FamiStudio export: DPCM past 8 KB on the FME-7 bank-switching build', () => {
  // Future_Re-ference has more DPCM than the 8 KB at $C000: the export moves to player-fme7, which switches the
  // $C000 PRG bank per sample (FAMISTUDIO_USE_DPCM_BANKSWITCHING), so no sample is dropped.
  it('keeps every sample, writes 5-byte sample entries with a bank byte, and places each 8 KB slice in its bank', async () => {
    const fur = readFileSync(path.join(root, 'public/data/songs/furnace/nes/Future_Re-ference.fur'));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    const song = furnaceToFamistudio(m, 0, 0x2000);
    const meta = JSON.parse(readFileSync(path.join(root, 'public/nes/famistudio/player-fme7.json'), 'utf8')) as FamistudioMeta;
    const banks = meta.dpcmBanks!;
    expect(banks).toEqual([14, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(song.fme7).toBe(true);
    expect(song.dpcm.length).toBeGreaterThan(0x2000);
    expect(song.lossy.some((l) => l.startsWith('DPCM samples past'))).toBe(false);
    expect(song.sizes.samples % 5).toBe(0);
    const used = new Set<number>();
    for (let i = 0; i < song.sizes.samples / 5; i++) {
      const e = song.sizes.header + i * 5;
      expect(banks).toContain(song.music[e + 4]);
      used.add(song.music[e + 4]);
    }
    expect(used.size).toBeGreaterThan(1);

    const player = new Uint8Array(readFileSync(path.join(root, 'public/nes/famistudio/player-fme7.nes')));
    const rom = buildFamistudioRom(player, meta, song);
    for (let k = 0; k * 0x2000 < song.dpcm.length; k++) {
      const at = 16 + banks[k] * 0x2000;
      const slice = song.dpcm.subarray(k * 0x2000, (k + 1) * 0x2000);
      expect(Array.from(rom.subarray(at, at + slice.length))).toEqual(Array.from(slice));
    }
    // Each entry's bank byte selects the slice that holds its bytes: $4012/$4013 (offset, length) read inside that 8 KB slice
    // (Future_Re-ference samples 0 and 7 share $C000 in different banks; frame 2853 plays sample 7 from bank 0).
    for (let i = 0; i < song.sizes.samples / 5; i++) {
      const e = song.sizes.header + i * 5, off = song.music[e] * 64, len = song.music[e + 1] * 16 + 1, k = banks.indexOf(song.music[e + 4]);
      expect(off + len).toBeLessThanOrEqual(0x2000);
      const at = 16 + song.music[e + 4] * 0x2000 + off;
      expect(Array.from(rom.subarray(at, at + len))).toEqual(Array.from(song.dpcm.subarray(k * 0x2000 + off, k * 0x2000 + off + len)));
    }
  });
});
