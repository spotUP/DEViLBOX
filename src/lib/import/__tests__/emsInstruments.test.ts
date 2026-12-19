/**
 * The EMS parser made 15 nameless placeholders and never read the samples behind the patterns.
 * Expected: the instrument table of third-party/nuade/players/ems. The format stores no names.
 */
import { describe, it, expect } from 'vitest';
import { exportEms } from '@/lib/export/EmsExporter';
import { parseEMSFile } from '../formats/EMSParser';
import { expectPlayerSample, gridInstrumentsMissing, samplers, songFile, type PlayerRow } from './helpers/playerInstruments';

const PLAYER: PlayerRow[] = [
  [1, 7000, 0, 0, 'a3fbb387fcc6fd16270e7058ba4f8a13', ''],
  [2, 6924, 0, 0, '5b83f0085222391e7b04b30daafbf2b9', ''],
  [3, 8400, 4412, 3988, '75301861c5777dba150172ba975234e7', ''],
  [4, 2582, 0, 0, '478cd773c159b30a5ddc0537f2c0e1ee', ''],
  [5, 9290, 0, 0, 'eb391e36e79620758b8761b4bfdb1dda', ''],
  [6, 1310, 0, 0, 'bc8298fda5ac3ba13f6fe0b6f832dc9c', ''],
];

const FILE = songFile('ems/je taime.ems');
const load = async (b: Uint8Array = FILE) => parseEMSFile(b.slice().buffer, 'je taime.ems');

describe('EMS instruments hold the samples the player plays', () => {
  it('has exactly the samples of the file, numbered as the grid numbers them', async () => {
    const song = await load();
    expect(samplers(song).map((i) => i.id)).toEqual(PLAYER.map(([id]) => id));
    expect(gridInstrumentsMissing(song)).toEqual([]);
  });

  it.each(PLAYER)('instrument %i: %i bytes, loop %i + %i', async (...row) => expectPlayerSample(await load(), row));

  it('an unedited song still saves the same bytes', async () => {
    expect(Buffer.compare(Buffer.from((await exportEms(await load())).data), Buffer.from(FILE))).toBe(0);
  });
});
