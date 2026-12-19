/**
 * SynTracker instruments 1-16 are 32-byte synth waves and 17-32 samples. The parser made volume-0 placeholders of all 32.
 * Expected: stk_instrument_pcm of third-party/nuade/players/syntracker.
 */
import { describe, it, expect } from 'vitest';
import { exportSynTrackerFile } from '@/lib/export/SynTrackerExporter';
import { parseSynTrackerFile } from '../formats/SynTrackerParser';
import { expectPlayerSample, gridInstrumentsMissing, samplers, songFile, type PlayerRow } from './helpers/playerInstruments';

const PLAYER: PlayerRow[] = [
  [1, 32, 0, 32, 'dcd4d50167ef120fe2cdf810ad907b5e', 'Diz Testsong called Storm (!?)'],
  [2, 32, 0, 32, '74083526387e9809db8801e0a9ddb9fb', 'Was crapped 2gether by Twice!!'],
  [3, 32, 0, 32, 'dbda4900b6ad8b465beb82a3664ebba3', ''],
  [4, 32, 0, 32, '70bc8f4b72a86921468bf8e8441dce51', ''],
  [5, 32, 0, 32, '70bc8f4b72a86921468bf8e8441dce51', ''],
  [6, 32, 0, 32, '70bc8f4b72a86921468bf8e8441dce51', ''],
  [7, 32, 0, 32, '70bc8f4b72a86921468bf8e8441dce51', ''],
  [8, 32, 0, 32, '70bc8f4b72a86921468bf8e8441dce51', ''],
  [9, 32, 0, 32, '70bc8f4b72a86921468bf8e8441dce51', ''],
  [10, 32, 0, 32, '70bc8f4b72a86921468bf8e8441dce51', ''],
  [11, 32, 0, 32, '70bc8f4b72a86921468bf8e8441dce51', ''],
  [12, 32, 0, 32, '70bc8f4b72a86921468bf8e8441dce51', ''],
  [13, 32, 0, 32, '70bc8f4b72a86921468bf8e8441dce51', ''],
  [14, 32, 0, 32, '70bc8f4b72a86921468bf8e8441dce51', ''],
  [15, 32, 0, 32, '70bc8f4b72a86921468bf8e8441dce51', ''],
  [16, 32, 0, 32, '3b27ff8cb42ae0aed54d33c5fcc720d5', ''],
  [17, 2414, 0, 0, 'fbf63ce7af7565047abe58196b13dc60', 'PinballDreams-Snare'],
  [18, 3718, 0, 0, '27bf269bc97a73318fc2b6b7b0f62767', 'PinballDreams-BD'],
  [19, 688, 0, 0, '086ab483b2af50ce3287f1a2192fe194', 'PD-SteelWheel-Claps'],
  [20, 772, 0, 0, 'e5fcd81bed164e6891da5cec6209e6f7', 'PD-Nightmare-Hihat'],
  [21, 2278, 0, 0, '37aee6f9928844f7f82f9a88f6f51111', 'PD-SteelWheel-Hihat'],
  [22, 6458, 0, 0, '0b32efcff284640ac542a274d7259178', 'PD-Ignition-BD+Hihat'],
  [23, 2172, 0, 0, 'c817c59222fec39771b77813af9b43a8', 'PD-BeatBox-Synthy'],
  [24, 6910, 0, 0, 'd86be4ef47c258b560f78f631326bf02', 'PD-Ignition-Synthy'],
  [25, 5004, 497, 3958, '6dab4bdfdd73a2395d66b9a4d8009dfd', 'coldwindice'],
  [26, 6770, 0, 0, 'd808e918a9fc1cde5e03182d2a29379d', 'PinballDreams-Snare2'],
];

const FILE = songFile('syntracker/storm.synmod');
const load = async (b: Uint8Array = FILE) => parseSynTrackerFile(b.slice().buffer, 'storm.synmod');

describe('SynTracker instruments hold the waves and samples the player plays', () => {
  it('has exactly the samples of the file, numbered as the grid numbers them', async () => {
    const song = await load();
    expect(samplers(song).map((i) => i.id)).toEqual(PLAYER.map(([id]) => id));
    expect(gridInstrumentsMissing(song)).toEqual([255]); // COLUMN_KEEP: a new pitch, the instrument keeps playing
  });

  it.each(PLAYER)('instrument %i: %i bytes, loop %i + %i', async (...row) => expectPlayerSample(await load(), row));

  it('an unedited song still saves the same bytes', async () => {
    expect(Buffer.compare(Buffer.from(exportSynTrackerFile(await load())), Buffer.from(FILE))).toBe(0);
  });

  it('keeps the names composers wrote in slots without a sample', async () => {
    const song = parseSynTrackerFile(songFile('syntracker/autumn melodies.synmod').slice().buffer, 'autumn melodies.synmod');
    const empty = song.instruments.filter((i) => i.synthType !== 'Sampler');
    expect(samplers(song)).toHaveLength(20);
    expect(empty).toHaveLength(5);
    expect(empty.every((i) => i.name.trim() !== '')).toBe(true);
  });
});
