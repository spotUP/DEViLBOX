/**
 * Delta Music 2 stores each track's loop position at 0xFCA as a BYTE offset into the track (2 bytes per entry):
 * the replayer (third-party/nuade/players/deltamusic2/deltamusic2.c next_block) adds 2 per entry and resets
 * track_pos to loop_pos. anthrox_intro.dm2 has ch1 loop 8 of 16 bytes and ch3 loop 20 of 32 bytes, so a wrapped
 * position must restart at entry 4 / entry 10, not at entry 0.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseDeltaMusic2File } from '../DeltaMusic2Parser';
import { exportDeltaMusic2 } from '@/lib/export/DeltaMusic2Exporter';
import '@engine/uade/encoders/index';

const F = 'public/data/songs/delta-music-2/anthrox_intro.dm2';

describe('Delta Music 2 track loop position is in bytes', () => {
  it(`${F}: wrapped positions play the entry at loopBytes / 2`, () => {
    const bytes = new Uint8Array(readFileSync(F));
    const u16 = (o: number) => (bytes[o] << 8) | bytes[o + 1];
    const loops = [0, 1, 2, 3].map((ch) => u16(0xFCA + ch * 4));
    const lens = [0, 1, 2, 3].map((ch) => u16(0xFCA + ch * 4 + 2));
    const trackStart = (ch: number) => 0xFDA + lens.slice(0, ch).reduce((a, b) => a + b, 0);
    const blockData = 0xFDA + lens.reduce((a, b) => a + b, 0) + 4;
    const song = parseDeltaMusic2File(bytes, F)!;
    const layout = song.uadePatternLayout!;
    let checked = 0;
    for (const ch of [1, 3]) {
      const entries = lens[ch] / 2;
      const loopEntry = loops[ch] / 2;
      expect(loopEntry, 'fixture loop must be past entry 0').toBeGreaterThan(0);
      for (let pos = entries; pos < song.patterns.length; pos++) {
        const entry = loopEntry + ((pos - loopEntry) % (entries - loopEntry));
        const block = bytes[trackStart(ch) + entry * 2];
        expect(layout.getCellFileOffset!(pos, 0, ch), `pos ${pos} ch ${ch}`).toBe(blockData + block * 64);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it(`${F}: load-export keeps every channel's loop bytes`, async () => {
    const bytes = new Uint8Array(readFileSync(F));
    const out = new Uint8Array(await (await exportDeltaMusic2(parseDeltaMusic2File(bytes, F)!)).data.arrayBuffer());
    for (let ch = 0; ch < 4; ch++) {
      const o = 0xFCA + ch * 4;
      expect([out[o], out[o + 1]], `ch ${ch} loop`).toEqual([bytes[o], bytes[o + 1]]);
    }
  });

  it('rebuilt export writes the restart position as a byte loop', async () => {
    const song = { ...parseDeltaMusic2File(new Uint8Array(readFileSync(F)), F)!, deltaMusic2FileData: undefined, restartPosition: 3 };
    const out = new Uint8Array(await (await exportDeltaMusic2(song)).data.arrayBuffer());
    for (let ch = 0; ch < 4; ch++) expect((out[0xFCA + ch * 4] << 8) | out[0xFCA + ch * 4 + 1], `ch ${ch}`).toBe(6);
  });
});
