import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: porta slide under an arp macro that has played out', () => {
  // carve_your_own_path pulse1 order 34 row 6 (frame 6546): a 0302 porta note under the instrument arp macro [12, 0], with a
  // 0488 vibrato 19 frames later. The porta row was taken as an arp restart, so the vibrato could not join the slide envelope
  // and the slide fell back to a period-linear 0x50 (151 / 160 for Furnace's 150 / 159; 4 bad frames in nes-famistudio-check).
  // A porta note does not restart the macro, and a macro resting on 0 adds nothing: the slide stays an exact envelope.
  it('carve_your_own_path keeps that slide out of the lossy spans', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/carve_your_own_path.fur'));
    const { pitchLossy } = furnaceToFamistudio(await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer), 0, 0x2000);
    const lossyAt = (ch: number, frame: number): boolean => pitchLossy.some((s) => s.ch === ch && s.from <= frame && frame < s.to);
    expect([lossyAt(0, 6547), lossyAt(2, 6547)]).toEqual([false, false]);
  }, 300_000);
});
