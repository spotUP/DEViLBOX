/**
 * The AProSys parser made nameless placeholders and never read the sample records.
 * Expected: aps_sample_pcm of third-party/nuade/players/aprosys. Instruments that generate their wave have no sample
 * (aProSysKeyboardVoice.test.ts plays them); the format stores no names.
 */
import { describe, it, expect } from 'vitest';
import { exportAProSys } from '@/lib/export/AProSysExporter';
import { parseAProSysFile } from '../formats/AProSysParser';
import { expectPlayerSample, gridInstrumentsMissing, samplers, songFile, type PlayerRow } from './helpers/playerInstruments';

const FOLDER = 'aprosys/Petter A. Urkedal/';
const SONGS: [file: string, slots: number, player: PlayerRow[]][] = [
  ['slowevolution.aps', 9, [
    [1, 64, 0, 64, '5339dd918963a60947b782a0f8e85998', ''],
    [2, 64, 0, 64, 'a642d7435753de5adf2ee1b773022afc', ''],
    [3, 64, 0, 64, '6c877337823c9d681d15e9a3cbf71bca', ''],
    [4, 64, 0, 64, '3bf0b5587d0fca2bbc00b200c3c39437', ''],
  ]],
  ['cliffs.aps', 8, [
    [5, 6580, 0, 0, 'dc59c668bc2dc87d6e3b97e62fb9f243', ''],
  ]],
  ['simplemelody.aps', 3, []],
];

const load = (file: string) => parseAProSysFile(songFile(FOLDER + file).slice().buffer, file);

describe.each(SONGS)('AProSys %s: instruments hold the samples the player plays', (file, slots, player) => {
  it('has exactly the samples of the file, numbered as the grid numbers them', () => {
    const song = load(file);
    expect(song.instruments).toHaveLength(slots);
    expect(samplers(song).map((i) => i.id)).toEqual(player.map(([id]) => id));
    expect(gridInstrumentsMissing(song)).toEqual([]);
    for (const row of player) expectPlayerSample(song, row);
  });

  it('an unedited song still saves the same bytes', async () => {
    expect(Buffer.compare(Buffer.from((await exportAProSys(load(file))).data), Buffer.from(songFile(FOLDER + file)))).toBe(0);
  });
});
