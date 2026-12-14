// Wave synth (instrument WS tab) is baked into extra wavetables plus a wave envelope; songs too full for that export unbaked.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { furnaceToHusic, type HusicLayout } from '../husicSong';

const root = join(__dirname, '../../../../..');
const player = readFileSync(join(root, 'public/pce/player.pce'));
const layout = JSON.parse(readFileSync(join(root, 'public/pce/player.json'), 'utf8')) as HusicLayout;

async function exportSong(song: string) {
  const b = readFileSync(join(root, 'public/data/songs/furnace/pce', song));
  const m = await parseFurnaceSong(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer);
  return furnaceToHusic(m, 0, player, layout);
}

describe('HuSIC wave synth', () => {
  it('bakes a song whose tables fit (continuity_error)', async () => {
    const { lossy } = await exportSong('continuity_error.fur');
    expect(lossy.filter((l) => l.includes('wave synth'))).toEqual([]);
  });

  it('still exports a nearly full wave-synth song (fd_PCB)', async () => {
    const { rom } = await exportSong('fd_PCB.fur');
    expect(rom.length).toBeGreaterThan(0);
  });
});
