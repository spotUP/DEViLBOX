// Tremolo (07xy), fine volume slides (F3xx/F4xx), panbrello (84xy) bake into driver events.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { furnaceToHusic, type HusicLayout } from '../husicSong';

const root = join(__dirname, '../../../../..');
const player = readFileSync(join(root, 'public/pce/player.pce'));
const layout = JSON.parse(readFileSync(join(root, 'public/pce/player.json'), 'utf8')) as HusicLayout;

async function lossyOf(song: string) {
  const b = readFileSync(join(root, 'public/data/songs/furnace/pce', song));
  const m = await parseFurnaceSong(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer);
  return furnaceToHusic(m, 0, player, layout).lossy;
}

describe('HuSIC volume and pan effects', () => {
  it('bakes 07xx tremolo (Warpdrive_Engage)', async () => {
    expect((await lossyOf('Warpdrive_Engage.fur')).filter((l) => l.includes('07xx'))).toEqual([]);
  });
  it('bakes F4xx fine slides and 84xx panbrello (Processing Plant)', async () => {
    expect((await lossyOf('Processing Plant 2025 Edit.fur')).filter((l) => /F4xx|84xx/.test(l))).toEqual([]);
  });
  it('plays volume slides over a volume macro through the driver channel attenuation ($F3)', async () => {
    for (const song of ['Processing Plant 2025 Edit.fur', 'fd_PCB.fur', 'Final_Fight_Metro_City_Slums.fur']) {
      const lossy = await lossyOf(song);
      expect(lossy.filter((l) => l.includes('over a volume macro'))).toEqual([]);
      expect(lossy.filter((l) => l.includes('more than 128 volume envelopes'))).toEqual([]);
    }
  });
});
