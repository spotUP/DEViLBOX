/**
 * Old .fur time base: FurnaceSongParser folds timeBase + 1 into the speeds (fur.cpp), and Furnace playback no longer reads it,
 * so the HuSIC row length must not multiply by it a second time.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { furnaceToHusic, type HusicLayout } from '../husicSong';

const root = join(__dirname, '../../../../..');
const player = readFileSync(join(root, 'public/pce/player.pce'));
const layout = JSON.parse(readFileSync(join(root, 'public/pce/player.json'), 'utf8')) as HusicLayout;
const load = async () => {
  const b = readFileSync(join(root, 'public/data/songs/furnace/pce/Ma-Da-Ra.fur'));
  return parseFurnaceSong(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer);
};

describe('HuSIC export time base', () => {
  it('a song whose time base is already in its speeds plays as long as the same speeds without one', async () => {
    const plain = await load();
    const based = await load();
    based.subsongs[0].timeBase = 1; // parser output of an old file: speeds already multiplied, timeBase kept for display
    const a = furnaceToHusic(plain, 0, player, layout), b = furnaceToHusic(based, 0, player, layout);
    expect(b.frames).toBe(a.frames);
    expect(b.loopFrame).toBe(a.loopFrame);
  });
});
