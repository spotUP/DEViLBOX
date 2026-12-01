import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: DPCM note on a non-NES (STD) instrument', () => {
  // nes_feature_test: instrument 12 "DPCM" is STD type, sample 0 is 16000 Hz. Furnace 0.6.8.3 writes $4010 rate 12 for both
  // C-4 and C-0 (sample rate, no note pitch; sample = note % 12), and B-7 (sample 11, absent) only stops the channel.
  it('writes the sample-rate DPCM rate regardless of the note, like the Furnace reference', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/nes_feature_test.fur'));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    const song = furnaceToFamistudio(m, 0, 0x2000);
    const smpOff = song.sizes.header;
    const rates = Array.from({ length: song.sizes.samples / 4 }, (_, i) => song.music[smpOff + i * 4 + 2] & 15);
    expect(rates).toContain(12);
    expect(rates).not.toContain(0); // C-0 used to export 16000/16 = 1000 Hz, rate 0
    expect(song.lossy.some((l) => l.startsWith('DPCM note without a sample'))).toBe(true); // B-7
  });

  // Order 12: C-4 with 2005, then C-4 with 200F. Furnace's VGM writes $4010 = 5 and 15 (DIV_CMD_SAMPLE_FREQ -> nextDPCMFreq).
  it('takes the 20xx DPCM frequency on the note row as that note\'s rate', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/nes_feature_test.fur'));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    const song = furnaceToFamistudio(m, 0, 0x2000);
    const rates = Array.from({ length: song.sizes.samples / 4 }, (_, i) => song.music[song.sizes.header + i * 4 + 2] & 15);
    expect(rates).toEqual([12, 5, 15]);
    expect(song.lossy.some((l) => l.startsWith('effect 20 on DPCM'))).toBe(false);
  });
});
