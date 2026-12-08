import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: chained slide envelope keeps the fine pitch it was built on', () => {
  // carve_your_own_path pulse 2 (frame 11788): a chained slide envelope built while fine pitch was -2 must keep -2
  // (envFine = fineSent when the envelope is built). Dropping that capture (envFine = 0) re-keys the fine pitch on the
  // following rows and grows the pulse 2 stream from 2996 to 3046 bytes, with the ROM one period off (-1 for -2).
  // shortcut: a stream-size bound, not a decoded opcode check; replace with a stream decoder if one is added.
  it('carve_your_own_path pulse 2 stream stays at the size the envFine capture gives', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/carve_your_own_path.fur'));
    const song = furnaceToFamistudio(await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer), 0, 0x2000);
    expect(song.sizes.streams[1]).toBeLessThanOrEqual(2996);
  }, 300_000);
});
