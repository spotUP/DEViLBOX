import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { encodeEnvelope, furnaceToFamistudio } from '../famistudioSong';

/** Song data and the leading bytes of the relative pitch envelope that plays `periods` after `before`, as hex. */
const hex = (b: ArrayLike<number>): string => Array.from(b, (v) => v.toString(16).padStart(2, '0')).join(' ');
const steps = (before: number, periods: number[]): string =>
  hex(encodeEnvelope(periods.map((p, i) => p - (i ? periods[i - 1] : before)), -1, -1, 'pitch', true).slice(0, periods.length + 1));
const rise = async (): Promise<string> => {
  const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/Rise_against_the_ashes_to_the_new_dawn.fur'));
  return hex(furnaceToFamistudio(await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer), 0, 0x2000).music);
};

// Periods below: Furnace's VRC6 chip core playing the song (register trace of the dispatch WASM), VRC6 pulse 2.
describe('FamiStudio export: 01xx slides under a running 04xy vibrato (Rise)', () => {
  // Order 12 row 12: 0108 under 0444, stopped at row 20 by an 01 with no value byte; the ROM held 88 to the next note.
  it('keeps the vibrato on the reached pitch when an 01 with no value stops the slide (frame 4680)', async () => {
    const slide = [175, 172, 169, 166, 164, 162, 160, 159, 157, 156, 154, 152, 149, 147, 144, 142, 139, 136, 134, 132, 130, 128, 127, 126,
      124, 123, 122, 120, 118, 116, 114, 112, 109, 107, 106, 104, 103, 101, 100, 100, 99, 98, 96, 95, 93, 92, 90, 89];
    const held = [88, 88, 87, 87, 87, 88, 88, 89, 89, 89, 90, 90, 90, 89, 89, 89];
    expect(await rise()).toContain(steps(179, [...slide, ...held]));
  }, 300_000);

  // Order 43 row 62: D#4 011C under 0411 with a looping arp macro, which Furnace skips during the slide.
  it('follows the slide curve of a note whose arp macro the slide holds (frame 18398)', async () => {
    expect(await rise()).toContain(steps(359, [341, 323, 307, 292, 277, 263, 250, 238, 227, 215, 204, 194, 184, 175, 167]));
  }, 300_000);
});
