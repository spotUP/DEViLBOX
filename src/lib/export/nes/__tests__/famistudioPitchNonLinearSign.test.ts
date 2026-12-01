import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { encodeEnvelope, furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: instrument pitch macro under non-linear pitch', () => {
  // Furnace non-linear pitch plays period = base - pitch2 (engine.cpp:1934-1937, nes.cpp:350 adds the relative macro to
  // pitch2); the FamiStudio engine adds its pitch envelope to the note period (famistudio_ca65.s get_note_pitch_macro).
  // Future_Re-ference.fur (linearPitch 0), instrument 15 "Triangle - Tom": relative pitch macro [0, -21] loop 1. Furnace
  // plays C-5 106 then 127; the unnegated envelope played 85 (triangle frame 7759).
  it('sends the macro negated', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/Future_Re-ference.fur'));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    expect(Number(m.compatFlags?.linearPitch)).toBe(0);
    const hex = (b: number[]): string => b.map((v) => v.toString(16).padStart(2, '0')).join(' ');
    const music = hex([...furnaceToFamistudio(m, 0, 0x2000).music]);
    expect(music).toContain(hex(encodeEnvelope([0, 21], 1, -1, 'pitch', true)));
    expect(music).not.toContain(hex(encodeEnvelope([0, -21], 1, -1, 'pitch', true)));
  });
});
