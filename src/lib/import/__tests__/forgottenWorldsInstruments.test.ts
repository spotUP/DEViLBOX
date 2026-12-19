/**
 * The instruments of a Forgotten Worlds song are the samples of the file, under the number the grid shows.
 * The expected rows are what the player's own C code (third-party/nuade/players/forgottenworlds) gives for each song, not output of this importer.
 */
import { describe, it, expect } from 'vitest';
import { exportForgottenWorlds } from '@/lib/export/ForgottenWorldsExporter';
import { parseForgottenWorldsFile } from '../formats/ForgottenWorldsParser';
import { expectPlayerSample, samplers, songFile, type PlayerRow } from './helpers/playerInstruments';

const FOLDER = 'forgotten-worlds/';

/** File, instrument slots, the player's samples. */
const SONGS: Array<[string, number, PlayerRow[]]> = [
  ['forgotten worlds intro.fw', 5, [
    [1, 3402, 0, 4, '774f72bef294c60f8428c1c47822b6ea', ''],
    [2, 5310, 2, 5308, 'aa40e89a0efbb170bcfefbd158d61924', ''],
    [3, 4290, 1396, 2894, '3bbb3e6af027ab1c7646fb0273a9a280', ''],
    [4, 320, 2, 318, 'ed1ec6f1d36dd460e8dcac30403314db', ''],
    [5, 8432, 7674, 758, '2de75cdb4f715e3eb910eea7c7e8cc1a', ''],
  ]],
  ['forgotten worlds level1&3.fw', 6, [
    [1, 9098, 7834, 1264, 'f7b204dc318f0f17a05975a5e94556fa', ''],
    [2, 9098, 7834, 1264, 'f7b204dc318f0f17a05975a5e94556fa', ''],
    [3, 8578, 3600, 4978, '25688185e53404a35aabd42271758e56', ''],
    [4, 320, 2, 318, 'ed1ec6f1d36dd460e8dcac30403314db', ''],
    [5, 4290, 1396, 2894, '3bbb3e6af027ab1c7646fb0273a9a280', ''],
    [6, 5602, 5160, 442, 'c69e7f07eb23ef788d81c0e599756fe9', ''],
  ]],
  ['forgotten worlds theend.fw', 4, [
    [1, 6898, 6012, 886, '3bb594acc9a7e1e0f372b5c1ef7a352b', ''],
    [2, 5602, 5160, 442, 'c69e7f07eb23ef788d81c0e599756fe9', ''],
    [3, 4290, 1396, 2892, '3bbb3e6af027ab1c7646fb0273a9a280', ''],
    [4, 4290, 1396, 2892, '3bbb3e6af027ab1c7646fb0273a9a280', ''],
  ]],
];

const load = (file: string) => parseForgottenWorldsFile(songFile(FOLDER + file).slice().buffer, file);

describe.each(SONGS)('Forgotten Worlds %s: instruments hold the samples the player plays', (file, slots, player) => {
  it('has exactly the samples of the file', () => {
    const song = load(file);
    expect(song.instruments).toHaveLength(slots);
    expect(samplers(song).map((i) => i.id)).toEqual(player.map(([id]) => id));
    for (const row of player) expectPlayerSample(song, row);
  });

  it('an unedited song still saves the same bytes', async () => {
    expect(Buffer.compare(Buffer.from((await exportForgottenWorlds(load(file))).data), Buffer.from(songFile(FOLDER + file)))).toBe(0);
  });
});
