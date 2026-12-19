/**
 * The instruments of a Leggless Music Editor song are the samples of the file, under the number the grid shows.
 * The expected rows are what the player's own C code (third-party/nuade/players/legglessmusiceditor) gives for each song, not output of this importer.
 */
import { describe, it, expect } from 'vitest';
import { exportLME } from '@/lib/export/LMEExporter';
import { parseLMEFile } from '../formats/LMEParser';
import { expectPlayerSample, samplers, songFile, type PlayerRow } from './helpers/playerInstruments';

const FOLDER = 'leggless-music-editor/';

/** File, instrument slots, the player's samples. */
const SONGS: Array<[string, number, PlayerRow[]]> = [
  ['the punisher gameover.lme', 6, [
    [4, 3004, 0, 0, 'db47df383154b2d1c3f177b75cd269be', ''],
    [5, 2882, 0, 0, '6ad9ea532f05352f77cf50bcc7172560', ''],
  ]],
];

const load = (file: string) => parseLMEFile(songFile(FOLDER + file).slice().buffer, file);

describe.each(SONGS)('Leggless Music Editor %s: instruments hold the samples the player plays', (file, slots, player) => {
  it('has exactly the samples of the file', () => {
    const song = load(file);
    expect(song.instruments).toHaveLength(slots);
    expect(samplers(song).map((i) => i.id)).toEqual(player.map(([id]) => id));
    for (const row of player) expectPlayerSample(song, row);
  });

  it('an unedited song still saves the same bytes', async () => {
    expect(Buffer.compare(Buffer.from((await exportLME(load(file))).data), Buffer.from(songFile(FOLDER + file)))).toBe(0);
  });
});
