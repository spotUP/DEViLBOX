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

  it('compressRefs keeps ops after the last event', () => {
    const out = [0x80, 0x25, 0x81, 0x5f, 0x31, 0xf8];
    const packed = compressRefs(out, [2, 3], [], 0);
    expect(packed.out).toEqual(out);
    expect(packed.loopAt).toBe(0);
  });
});
