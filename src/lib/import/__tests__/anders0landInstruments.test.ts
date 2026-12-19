/**
 * The instruments of an Anders 0land song are the samples of the file, under the number the grid shows.
 * The expected rows are what the player's own C code (third-party/nuade/players/andersoland) gives for each song, not output of this importer.
 */
import { describe, it, expect } from 'vitest';
import { exportAnders0land } from '@/lib/export/Anders0landExporter';
import { parseAnders0landFile } from '../formats/Anders0landParser';
import { expectPlayerSample, gridInstrumentsMissing, samplers, songFile, type PlayerRow } from './helpers/playerInstruments';

const FOLDER = 'anders-oland/';

/** File, instrument slots, the player's samples. */
const SONGS: Array<[string, number, PlayerRow[]]> = [
  ['hot.primemover_01', 8, [
    [1, 2, 0, 0, 'f3b25701fe362ec84616a93a45ce9998', ''],
    [2, 10960, 9942, 1018, '891cec5f7953a4567e15a06b563ad697', ''],
    [3, 5272, 0, 0, '18751b52e4d6c4116f464fa125b3a7d7', ''],
    [4, 9140, 8630, 510, 'f803265f0e453a59d9799f02bf726eb7', ''],
    [5, 2494, 0, 0, 'fc77593fca5bbf2c14ac416a6c30f675', ''],
    [6, 7914, 0, 0, 'b6cf539b626d58b69f0f7aa3bab46d47', ''],
    [7, 7682, 0, 0, '50d78b0a1cb93c85e5d6f7c0b9df9de7', ''],
    [8, 10000, 0, 0, 'b957e3e773d668ca8b1c5a11239eb0a7', ''],
  ]],
  ['primemover 07.hot', 4, [
    [2, 676, 644, 32, 'ae297e27e4364e6fc15329ab91771b30', ''],
    [3, 676, 644, 32, 'ae297e27e4364e6fc15329ab91771b30', ''],
    [4, 1618, 1436, 182, '7b71965f5ff4e59021c13b624fbfb5f8', ''],
  ]],
  ['primemover_01.hot', 8, [
    [1, 2, 0, 0, 'f3b25701fe362ec84616a93a45ce9998', ''],
    [2, 10960, 9942, 1018, '891cec5f7953a4567e15a06b563ad697', ''],
    [3, 5272, 0, 0, '18751b52e4d6c4116f464fa125b3a7d7', ''],
    [4, 9140, 8630, 510, 'f803265f0e453a59d9799f02bf726eb7', ''],
    [5, 2494, 0, 0, 'fc77593fca5bbf2c14ac416a6c30f675', ''],
    [6, 7914, 0, 0, 'b6cf539b626d58b69f0f7aa3bab46d47', ''],
    [7, 7682, 0, 0, '50d78b0a1cb93c85e5d6f7c0b9df9de7', ''],
    [8, 10000, 0, 0, 'b957e3e773d668ca8b1c5a11239eb0a7', ''],
  ]],
  ['primemover_09.hot', 2, [
    [2, 676, 644, 32, '9c9ec10251a716c869c3f039cb3525f5', ''],
  ]],
];

const load = (file: string) => parseAnders0landFile(songFile(FOLDER + file).slice().buffer, file);

describe.each(SONGS)('Anders 0land %s: instruments hold the samples the player plays', (file, slots, player) => {
  it('has exactly the samples of the file', async () => {
    const song = await load(file);
    expect(song.instruments).toHaveLength(slots);
    expect(samplers(song).map((i) => i.id)).toEqual(player.map(([id]) => id));
    expect(gridInstrumentsMissing(song)).toEqual([]);
    for (const row of player) expectPlayerSample(song, row);
  });

  it('an unedited song still saves the same bytes', async () => {
    expect(Buffer.compare(Buffer.from((await exportAnders0land(await load(file))).data), Buffer.from(songFile(FOLDER + file)))).toBe(0);
  });
});
