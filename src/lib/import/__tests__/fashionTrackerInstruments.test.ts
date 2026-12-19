/**
 * The instruments of a Fashion Tracker song are the samples of the file, under the number the grid shows.
 * The expected rows are what the player's own C code (third-party/nuade/players/fashiontracker) gives for each song, not output of this importer.
 */
import { describe, it, expect } from 'vitest';
import { exportFashionTracker } from '@/lib/export/FashionTrackerExporter';
import { parseFashionTrackerFile } from '../formats/FashionTrackerParser';
import { expectPlayerSample, gridInstrumentsMissing, samplers, songFile, type PlayerRow } from './helpers/playerInstruments';

const FOLDER = 'fashion-tracker/';

/** File, instrument slots, the player's samples. */
const SONGS: Array<[string, number, PlayerRow[]]> = [
  ['ivory tover ii.ex', 15, [
    [1, 9900, 0, 0, 'a3b245c4b71f8af0453452e487dd5db6', ''],
    [2, 9900, 0, 9900, 'bad85f3fed806d5237062d1ab4bfbdde', ''],
    [3, 4000, 0, 0, 'a31d01b5955f6fe2a7ddbc9ec977765e', ''],
    [4, 9000, 0, 0, 'c1b7dd19dd47c13e1cb77ec0b9cde256', ''],
    [5, 9900, 0, 0, 'ee6303d17979988bc2978b5ddda5fb00', ''],
    [6, 9900, 0, 0, 'a3b245c4b71f8af0453452e487dd5db6', ''],
    [7, 9900, 0, 0, 'a3b245c4b71f8af0453452e487dd5db6', ''],
    [8, 9400, 0, 0, '9d6e0c89ec882d8e151bd73cf0b7e4e2', ''],
    [9, 9900, 0, 0, 'a3b245c4b71f8af0453452e487dd5db6', ''],
    [10, 9900, 0, 0, 'a3b245c4b71f8af0453452e487dd5db6', ''],
    [11, 9900, 0, 0, 'a3b245c4b71f8af0453452e487dd5db6', ''],
    [12, 9900, 0, 0, 'a3b245c4b71f8af0453452e487dd5db6', ''],
    [13, 9900, 0, 0, 'a3b245c4b71f8af0453452e487dd5db6', ''],
    [14, 9900, 0, 0, 'a3b245c4b71f8af0453452e487dd5db6', ''],
    [15, 9900, 0, 0, 'a3b245c4b71f8af0453452e487dd5db6', ''],
  ]],
];

const load = (file: string) => parseFashionTrackerFile(songFile(FOLDER + file).slice().buffer, file);

describe.each(SONGS)('Fashion Tracker %s: instruments hold the samples the player plays', (file, slots, player) => {
  it('has exactly the samples of the file', () => {
    const song = load(file);
    expect(song.instruments).toHaveLength(slots);
    expect(samplers(song).map((i) => i.id)).toEqual(player.map(([id]) => id));
    expect(gridInstrumentsMissing(song)).toEqual([]);
    for (const row of player) expectPlayerSample(song, row);
  });

  it('an unedited song still saves the same bytes', async () => {
    expect(Buffer.compare(Buffer.from((await exportFashionTracker(load(file))).data), Buffer.from(songFile(FOLDER + file)))).toBe(0);
  });
});
