import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: volume macro release step', () => {
  // Furnace plays the release step once more on the tick of a note release (macroInt.cpp doMacro), while the driver's
  // release opcode jumps to the release index and reads it in that same frame. Future_Re-ference "Noise - Hi-Tat"
  // (volume 11 9 8 7 6 4 3 0, release at 7) left its hold a frame early on the noise channel (frame 2328).
  it('Future_Re-ference Hi-Tat repeats the release step after the sustain loop', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/Future_Re-ference.fur'));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    const music = Buffer.from(furnaceToFamistudio(m, 0, 0x2000).music);
    // header (release at 7), 11 9 8, loop 7, loop-back marker to 4, release 7, 6 4 3 0.
    const env = [7, 0xcb, 0xc9, 0xc8, 0xc7, 0x00, 4, 0xc7, 0xc6, 0xc4, 0xc3, 0xc0];
    expect(music.indexOf(Buffer.from(env))).toBeGreaterThanOrEqual(0);
  }, 300_000);
});
