/**
 * The Art and Magic parser made nameless placeholders and never read the 8SVX forms; the names are their NAME chunks.
 * Expected: the sample export of third-party/nuade/players/artandmagic. The player's init code writes 36 bytes of its
 * address table over the start of the first sample, so that row compares from byte 36 and the start with the file's BODY.
 */
import { describe, it, expect } from 'vitest';
import { exportArtAndMagic } from '@/lib/export/ArtAndMagicExporter';
import { samplePcm8 } from '@/lib/export/chipRamSamplePatch';
import { parseArtAndMagicFile } from '../formats/ArtAndMagicParser';
import { expectPlayerSample, gridInstrumentsMissing, samplers, songFile, type PlayerRow } from './helpers/playerInstruments';

const PLAYER: PlayerRow[] = [
  [1, 10568, 0, 0, '51cdfb7ddb2f86a5c8d2ac52b97636fa', 'l1.filmmegabass1', 36],
  [2, 10462, 0, 0, '70599bc92243d3683f5838e7a7c7f17e', 'l1.paukenbass1'],
  [3, 3618, 0, 3618, '85bffd740d959400a2fe8f56938e98f2', 'l1.filmviolin1'],
  [4, 11522, 0, 0, '748599ed0809e4e7a31c576e5917ee1a', 'l1.filmdrum1'],
  [5, 7740, 0, 0, '63ca31323fedacc10cd92d299261dc69', 'l1.filmchord1'],
  [6, 3618, 0, 3618, '85bffd740d959400a2fe8f56938e98f2', 'l1.filmviolin1'],
];

const FILE = songFile('art-and-magic/agony-level2.aam');
const load = async (b: Uint8Array = FILE) => parseArtAndMagicFile(b.slice().buffer, 'agony-level2.aam');

describe('Art and Magic instruments hold the samples the player plays', () => {
  it('has exactly the samples of the file, numbered as the grid numbers them', async () => {
    const song = await load();
    expect(samplers(song).map((i) => i.id)).toEqual(PLAYER.map(([id]) => id));
    expect(gridInstrumentsMissing(song)).toEqual([]);
  });

  it.each(PLAYER)('instrument %i: %i bytes, loop %i + %i', async (...row) => expectPlayerSample(await load(), row));

  it('an unedited song still saves the same bytes', async () => {
    expect(Buffer.compare(Buffer.from((await exportArtAndMagic(await load())).data), Buffer.from(FILE))).toBe(0);
  });

  it('starts the first sample with the first BODY chunk of the file', async () => {
    const body = Buffer.from(FILE).indexOf('BODY') + 8;
    const pcm = samplePcm8((await load()).instruments[0].sample)!;
    expect([...new Uint8Array(pcm.buffer, pcm.byteOffset, 64)]).toEqual([...FILE.subarray(body, body + 64)]);
  });
});
