import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { compressRefs, furnaceToFamistudio } from '../famistudioSong';

const parse = (name: string) => {
  const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes', name));
  return parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
};

describe('FamiStudio export: loop with a chip reset (loopModality 0/1)', () => {
  // Furnace resets the chip at the song end and replays up to the loop target with writes skipped (playback.cpp
  // playSub(true), engine.cpp reset()). The 1500 envelope and 16xx length the song ends with must be set back before
  // the loop jump: nes_feature_test pulse 1 stayed in envelope mode 0 and went silent at the loop (frame 697).
  it('nes_feature_test restores the hardware envelope before the loop jump', async () => {
    const m = await parse('nes_feature_test.fur');
    expect(m.compatFlags?.loopModality).toBe(1);
    const reset = furnaceToFamistudio(m, 0, 0x2000).music;
    const kept = furnaceToFamistudio({ ...m, compatFlags: { ...m.compatFlags!, loopModality: 2 } }, 0, 0x2000).music;
    expect(Buffer.from(reset).equals(Buffer.from(kept))).toBe(false);
    // 0x5f (envMode 3, force) len 31, then the 0x42 jump.
    expect(Buffer.from(reset).indexOf(Buffer.from([0x5f, 0x31, 0xf8, 0x42]))).toBeGreaterThanOrEqual(0);
  }, 300_000);

  // The same reset writes $4015 = $00, $1F on the loop tick (nes.cpp reset()). The ROM left both writes out
  // (Rise_against_the_ashes_to_the_new_dawn frame 25200, carve_your_own_path frame 13624).
  it('writes the chip reset of the song loop on the DPCM channel, only where Furnace resets', async () => {
    const m = await parse('nes_feature_test.fur');
    const resets = (loopModality: number) => {
      const music = Buffer.from(furnaceToFamistudio({ ...m, compatFlags: { ...m.compatFlags!, loopModality } }, 0, 0x2000).music);
      let n = 0;
      for (let at = music.indexOf(RESET); at >= 0; at = music.indexOf(RESET, at + 1)) n++;
      return n;
    };
    const RESET = Buffer.from([0x60, 0x1f]); // no 13xy/14xy/19xx of this song has the value $1F: 0 in loopModality 2
    expect([resets(0), resets(1), resets(2)]).toEqual([1, 1, 0]);
  }, 300_000);

  // Rise fades pulse 1 out with 0A02 in its last order; the first note after the loop (order 4 row 56) has no volume column.
  // Furnace's reset gives the channel full volume again, the ROM kept the faded one and left the note out (frames 27073-27120).
  it('gives a channel that faded out at the song end its volume back at the loop (Rise)', async () => {
    const m = await parse('Rise_against_the_ashes_to_the_new_dawn.fur');
    const music = (loopModality: number) =>
      Buffer.from(furnaceToFamistudio({ ...m, compatFlags: { ...m.compatFlags!, loopModality } }, 0, 0x2000).music);
    const fadeThenFull = (b: Buffer): boolean => {
      // 0x51 step -512 (0A02) to 0, waits up to the song end, $7F, then the 0x42 jump.
      for (let at = b.indexOf(FADE); at >= 0; at = b.indexOf(FADE, at + 1)) {
        const jump = b.indexOf(0x42, at + FADE.length);
        if (jump > 0 && jump - at < 24 && b[jump - 1] === 0x7f) return true;
      }
      return false;
    };
    const FADE = Buffer.from([0x51, 0x00, 0xf8, 0x00]);
    expect(music(0).indexOf(FADE)).toBeGreaterThanOrEqual(0);
    expect([fadeThenFull(music(0)), fadeThenFull(music(2))]).toEqual([true, false]);
  }, 300_000);

  it('compressRefs keeps ops after the last event', () => {
    const out = [0x80, 0x25, 0x81, 0x5f, 0x31, 0xf8];
    const packed = compressRefs(out, [2, 3], [], 0);
    expect(packed.out).toEqual(out);
    expect(packed.loopAt).toBe(0);
  });
});
