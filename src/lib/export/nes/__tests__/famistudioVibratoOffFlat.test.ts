import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { encodeEnvelope, furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: 0400 on a row with no note', () => {
  // Famitune1 triangle order 4 row 7 (song frame 1692): 0400 with no note. Furnace drops to the base period on that tick;
  // the engine's 0x4a only clears the override flag and keeps reading the vibrato envelope, so the vibrato ran on for
  // 5 frames (15 bad triangle frames in nes-famistudio-check). The row now sends a flat pitch override instead.
  it('Famitune1 sends a flat pitch override where the vibrato stops mid-note', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/Famitune1.fur'));
    const m = furnaceToFamistudio(await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer), 0, 0x2000).music;
    const flat = encodeEnvelope([0], -1, -1, 'pitch');
    const at = m.findIndex((_, i) => flat.every((v, k) => m[i + k] === v));
    // 0x49 + envelope address (music assembled at $8000)
    expect(m.some((v, i) => v === 0x49 && m[i + 1] === (at & 255) && m[i + 2] === 0x80 + (at >> 8))).toBe(true);
  }, 300_000);
});
