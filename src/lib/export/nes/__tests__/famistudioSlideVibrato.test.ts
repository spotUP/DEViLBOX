import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { encodeEnvelope, furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: linear-pitch slide under a running 04xy vibrato', () => {
  // Byte-Sized Bop order 5 (song frames 3052-3329): pulse1 0320 / 0328 / 0201 and pulse2 0318 / 0201 run while a 0465
  // vibrato is on. The slide used to fall back to a period-linear 0x50 slide under the absolute vibrato envelope (marked
  // pitch-lossy, up to 116 cents flat on pulse2 from frame 3274); slide + vibrato now go out as one relative pitch envelope.
  it('Byte-Sized Bop pulse1 / pulse2 slides under 0465 are sent as a pitch envelope, not a lossy 0x50 slide', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/Byte-Sized Bop.fur'));
    const song = furnaceToFamistudio(await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer), 0, 0x2000);
    expect(song.pitchLossy.filter((s) => s.ch <= 1 && s.from <= 3329 && s.to > 3052)).toEqual([]);
  }, 300_000);

  // Byte-Sized Bop pulse1 order 4 row 100 (song frame 2653): B-4 0305 with 0400, then a lone 0465 at row 114 while the
  // slide still runs. The vibrato used to replace the slide envelope with an absolute override plus a 0x50 slide (marked
  // pitch-lossy, 49 frames over 30 cents off); the late vibrato is now merged into the one slide envelope.
  it('Byte-Sized Bop pulse1 0465 starting mid-slide stays inside the slide envelope', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/Byte-Sized Bop.fur'));
    const song = furnaceToFamistudio(await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer), 0, 0x2000);
    expect(song.pitchLossy.filter((s) => s.ch === 0 && s.from <= 2723 && s.to > 2653)).toEqual([]);
  }, 300_000);
});

describe('FamiStudio export: non-linear slide with E5xx fine pitch', () => {
  // Future_Re-ference (linearPitch 0) pulse2 order 37 rows 23-143 (song frames 9163-9215): a note every row under a held
  // 02 40 slide, with E581..E586. Non-linear E5xx subtracts raw period units; the slide envelope applied it as a pitch
  // ratio after cancelling the driver's fine pitch, so each row stepped +65..+70 instead of +64.
  it('Future_Re-ference pulse2 02 40 under E581..E586 steps +64 per frame, not +64 plus the fine pitch', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/Future_Re-ference.fur'));
    const hex = (b: number[]): string => b.map((v) => v.toString(16).padStart(2, '0')).join(' ');
    const music = hex([...furnaceToFamistudio(await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer), 0, 0x2000).music]);
    expect(music).toContain(hex(encodeEnvelope([64], -1, -1, 'pitch', true)));
    for (let v = 65; v <= 70; v++) expect(music).not.toContain(hex(encodeEnvelope([v], -1, -1, 'pitch', true)));
  }, 300_000);
});
