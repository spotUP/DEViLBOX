/**
 * The instruments of a Mike Davies song are the samples of the file, under the number the grid shows.
 * The expected rows are what the player's own C code (third-party/nuade/players/mikedavies) gives for the song, not output of this importer.
 */
import { it, expect } from 'vitest';
import { parseMikeDaviesFile } from '../formats/MikeDaviesParser';
import { expectPlayerSample, gridInstrumentsMissing, samplers, songFile, type PlayerRow } from './helpers/playerInstruments';

const PLAYER: PlayerRow[] = [
  [1, 2000, 0, 0, 'ecdc8a4cd8637987204d0a0c3c8a8a5b', ''],
  [2, 5100, 0, 0, '46b89d266000b9eecfe7f3ab1d0b9e0f', ''],
  [3, 9900, 0, 0, '4c96281882e81af02e1fa3515fa08388', ''],
  [4, 9900, 0, 0, '4c96281882e81af02e1fa3515fa08388', ''],
  [5, 16, 0, 0, '4ae71336e44bf9bf79d2752e234818a5', ''],
  [6, 9250, 500, 8750, '475f503b115ba06d68478c391e6625b6', ''],
  [7, 4824, 2410, 2414, '1b2af38e617ef46cceb712cf7aeacf22', ''],
];

it('Mike Davies strider.md: instruments hold the samples the player plays', () => {
  const song = parseMikeDaviesFile(songFile('mike-davies/strider.md').slice().buffer, 'strider.md');
  expect(samplers(song).map((i) => i.id)).toEqual(PLAYER.map(([id]) => id));
  for (const row of PLAYER) expectPlayerSample(song, row);
  expect(gridInstrumentsMissing(song)).toEqual([]);
});
