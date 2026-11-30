import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { furnaceToFamistudio, MMC5_SYSTEM, NES_SYSTEM, withEmpty2A03 } from '../famistudioSong';

const load = async (name: string) => {
  const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/multichip', name));
  return parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
};

describe('FamiStudio export: MMC5 song without a 2A03', () => {
  // invicibility: N163 (8 ch), MMC5 (3 ch), FDS (1 ch). MMC5 moves behind five empty 2A03 channels; N163 and FDS follow, dropped as lossy.
  it('maps MMC5 after N163 onto the 2A03 + MMC5 player with empty 2A03 channels', async () => {
    const m = await load('invicibility_mmc5_n163_fds.fur');
    const r = withEmpty2A03(m);
    expect(r.systems.slice(0, 2)).toEqual([NES_SYSTEM, MMC5_SYSTEM]);
    expect(r.systemChans.slice(0, 2)).toEqual([5, 3]);
    expect(r.chans).toBe(m.chans + 5);
    expect([...r.patterns.keys()].some((k) => /^0_[0-4]_/.test(k))).toBe(false);
    expect(r.subsongs[0].orders[5]).toEqual(m.subsongs[0].orders[8]); // MMC5 pulse 1 was Furnace channel 8
    const song = furnaceToFamistudio(m, 0, 0x2000);
    expect(song.chip).toBe('mmc5');
    expect(song.channelsWithNotes.slice(0, 5)).toEqual([false, false, false, false, false]);
    expect(song.channelsWithNotes[5] || song.channelsWithNotes[6]).toBe(true);
    expect(song.lossy.some((l) => l.startsWith('MMC5 PCM'))).toBe(true);
    expect(song.lossy.some((l) => l.startsWith('expansion chip system 140'))).toBe(true); // N163
  }, 300_000);

  it('leaves a 2A03-first song unchanged', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/Famitune1.fur'));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    expect(withEmpty2A03(m)).toBe(m);
  });
});
