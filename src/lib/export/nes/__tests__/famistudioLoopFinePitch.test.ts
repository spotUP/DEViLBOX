import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: fine pitch at the loop target', () => {
  // nes_feature_test order 24 sets E5FF and never resets it; the song loops to order 0 with a chip reset, where Furnace
  // plays at E580 (centre). The loop target row must send the 0x4e fine pitch 0 even with no E5 there, or the ROM
  // loops one semitone high (frame 697, pulse 1 and triangle).
  it('nes_feature_test pulse 1, pulse 2 and triangle reset fine pitch at the loop target', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/nes_feature_test.fur'));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    const song = furnaceToFamistudio(m, 0, 0x2000), z = song.sizes;
    let at = z.header + z.samples + z.envelopes;
    for (let c = 0; c < 3; c++) {
      const st = song.music.subarray(at, at + z.streams[c]), n = st.length;
      // The stream ends with the loop jump (0x42 lo hi) back to its own start: the loop target is the first row.
      expect([st[n - 3], st[n - 2] | (st[n - 1] << 8)]).toEqual([0x42, 0x8000 + at]);
      const k = [...st.subarray(0, 6)].indexOf(0x4e); // before the first note (pulse 1 has 0x46 xx first)
      expect(k).toBeGreaterThanOrEqual(0);
      expect(st[k + 1]).toBe(0);
      at += z.streams[c];
    }
  }, 300_000);
});
