/**
 * The Musical Enlightenment parser read the names and never the samples behind the command lists.
 * Expected: tme_instrument_pcm of third-party/nuade/players/musicalenlightenment.
 */
import { describe, it, expect } from 'vitest';
import { exportTME } from '@/lib/export/TMEExporter';
import { parseTMEFile } from '../formats/TMEParser';
import { expectPlayerSample, gridInstrumentsMissing, samplers, songFile, type PlayerRow } from './helpers/playerInstruments';

const PLAYER: PlayerRow[] = [
  [1, 1024, 0, 0, '9219205fd512307268cc6dc0b3abfa76', 'Bassdrum-1024use'],
  [2, 822, 0, 0, '2b73bd7c5b01d9d82294f87ccc43edbd', 'Snare822use'],
  [3, 3898, 3298, 600, '519c2f546e607840647a149c566ec3c8', 'R-Bass3898useL'],
  [4, 24, 0, 24, '95802f467f2d5f0868f7b47d48bbf639', 'C0-2'],
  [5, 32, 0, 32, '857b301c84c2cc47ebe2272c3d93f9df', 'CA0-2'],
  [6, 366, 0, 366, '04e045745994ab875ad8427483299e7d', 'R-Synth010-3704.mod+12'],
  [7, 24, 0, 24, '2d53c3e16c657faf32d480b3faa2c76c', 'R-Synth00C-4814.mod+17s'],
];

const FILE = songFile('the-musical-enlightenment/64 conversion.tme');
const load = async (b: Uint8Array = FILE) => parseTMEFile(b.slice().buffer, '64 conversion.tme');

describe('TME instruments hold the samples the player plays', () => {
  it('has exactly the samples of the file, numbered as the grid numbers them', async () => {
    const song = await load();
    expect(samplers(song).map((i) => i.id)).toEqual(PLAYER.map(([id]) => id));
    expect(gridInstrumentsMissing(song)).toEqual([]);
  });

  it.each(PLAYER)('instrument %i: %i bytes, loop %i + %i', async (...row) => expectPlayerSample(await load(), row));

  it('an unedited song still saves the same bytes', async () => {
    expect(Buffer.compare(Buffer.from((await exportTME(await load())).data), Buffer.from(FILE))).toBe(0);
  });
});
