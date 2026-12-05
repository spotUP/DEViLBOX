import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { encodeEnvelope, furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: 01/02 slide under non-linear pitch', () => {
  // Furnace non-linear pitch moves the period by the raw 02xx value per tick and runs past every note until the 0..2047
  // clamp (playback.cpp 0x02 portaNote, nes.cpp NOTE_PORTA). Future_Re-ference.fur (linearPitch 0) triangle order 10
  // row 96: F-4 02 30 plays 159 + 48 per frame = 207, 255, 303. A FamiStudio 0x50 slide stops on its target note
  // period and played 301 (triangle frame 3026); the slide is now an exact relative pitch envelope.
  it('sends Future_Re-ference triangle 02 30 as a +48 per frame pitch envelope', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/Future_Re-ference.fur'));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    expect(Number(m.compatFlags?.linearPitch)).toBe(0);
    const hex = (b: number[]): string => b.map((v) => v.toString(16).padStart(2, '0')).join(' ');
    const music = hex([...furnaceToFamistudio(m, 0, 0x2000).music]);
    expect(music).toContain(hex(encodeEnvelope([48, 48, 48], -1, -1, 'pitch', true)));
  }, 300_000);

  // A held 02 40 runs on over the note at pulse2 order 38 row 0 (A-4, instrument arp macro [12 12 0 0]): Furnace skips the
  // arp macro while the slide runs (nes.cpp:324 inPorta) and plays 126 + 64 = 190; the value-less 02 on row 1 stops the
  // slide, the arp macro rewrites baseFreq and plays its frames 1, 2 with no offset (63, 126). The ROM played 127, 127, 190.
  it('resumes the instrument arp and drops the slide offset when a held 02 stops (Future_Re-ference pulse2 frame 9217)', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/Future_Re-ference.fur'));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    const hex = (b: number[]): string => b.map((v) => v.toString(16).padStart(2, '0')).join(' ');
    const music = hex([...furnaceToFamistudio(m, 0, 0x2000).music]);
    expect(music).toContain(hex(encodeEnvelope([12, 0, 0, 12], 0, -1, 'arp'))); // the macro from its frame 1
    expect(music).toContain(hex(encodeEnvelope([-64], -1, -1, 'pitch', true))); // cancels the +64 the slide left
  }, 300_000);
});
