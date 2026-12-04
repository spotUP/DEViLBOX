/**
 * A Furnace slice kit is refused before it is written when its slices do not fit the chip's sample
 * memory (Furnace's own capacity/use from getMemCompo), laid out the way the chip's renderSamples does
 * (third-party/furnace-master/src/engine/platform/<chip>.cpp), with the numbers in the reason.
 */
import { describe, it, expect } from 'vitest';
import { sliceKitFit, sliceMemoryRefusal } from '../furnaceSliceMemory';
import { FurnaceDispatchPlatform as P } from '@engine/furnace-dispatch/platforms';
import { DIV_INS_ADPCMA, DIV_INS_ADPCMB } from '@/lib/export/FurnaceInstrumentEncoder';
import type { FurnaceMemCompo } from '@lib/export/dispatchRegCapture';

type Entries = FurnaceMemCompo['entries'];
const compo = (capacity: number, used: number, entries: Entries = []): FurnaceMemCompo =>
  ({ name: 'Sample ROM', capacity, used, entries });
const fits = (platform: number, c: FurnaceMemCompo, frames: number[], insType = 0) =>
  sliceKitFit(platform, insType, c, frames)?.ok;

describe('Furnace slice memory', () => {
  it('passes an exact fit and refuses one byte over where Furnace loads up to the top (Amiga)', () => {
    expect(fits(P.AMIGA, compo(2048, 1026), [1022])).toBe(true);
    expect(fits(P.AMIGA, compo(2048, 1026), [1023])).toBe(false);
  });

  it('aligns each Amiga sample to a word', () => {
    // 3 + pad + 3 + pad = 8 bytes, not 6.
    expect(sliceKitFit(P.AMIGA, 0, compo(2048, 2040), [3, 3])?.needed).toBe(8);
    expect(fits(P.AMIGA, compo(2048, 2042), [3, 3])).toBe(false);
  });

  it('refuses an exact fit where Furnace tests memPos+len>=capacity (Sound Unit, NES, YM2608, X1-010)', () => {
    expect(fits(P.SOUND_UNIT, compo(8192, 8092), [100])).toBe(false);
    expect(fits(P.SOUND_UNIT, compo(8192, 8092), [99])).toBe(true);
    // DPCM: 1 + 16 bytes for 128 frames, padded to 64.
    expect(fits(P.NES, compo(262144, 262144 - 64), [128])).toBe(false);
    expect(fits(P.NES, compo(262144, 262144 - 128), [128])).toBe(true);
  });

  it('keeps Sound Unit slices below the echo buffer', () => {
    const echo: Entries = [{ type: 9, name: 'Echo Buffer', asset: -1, begin: 8192 - 256, end: 8192 }];
    expect(fits(P.SOUND_UNIT, compo(8192, 7800, echo), [200])).toBe(false);
    expect(fits(P.SOUND_UNIT, compo(8192, 7800, echo), [100])).toBe(true);
  });

  it('pads ADPCM-B to 256 bytes on YM2608 and counts the 256-byte end marker in used', () => {
    // 2 frames = 1 byte, padded to 256; memPos = used - 256.
    expect(sliceKitFit(P.YM2608, 0, compo(262144, 256), [2])?.needed).toBe(256);
    expect(fits(P.YM2608, compo(262144, 262144 - 256), [2])).toBe(true);
    expect(fits(P.YM2608, compo(262144, 262144 - 256), [2, 2])).toBe(false);
  });

  it('moves an ADPCM-A sample that would cross a 1 MB bank to the next bank (YM2610)', () => {
    // memPos 0xFFF00: a 512-byte slice crosses, jumps to 0x100000.
    const fit = sliceKitFit(P.YM2610, DIV_INS_ADPCMA, compo(16777216, 0xfff00 + 256), [1024]);
    expect(fit?.needed).toBe(0x100 + 512);
    // ADPCM-B has no banks.
    expect(sliceKitFit(P.YM2610, DIV_INS_ADPCMB, compo(16777216, 0xfff00 + 256), [1024])?.needed).toBe(512);
  });

  it('adds the 32-byte loop block and 256-byte page on RF5C68', () => {
    expect(fits(P.RF5C68, compo(65536, 65536 - 256), [224])).toBe(true);
    expect(fits(P.RF5C68, compo(65536, 65536 - 256), [225])).toBe(false);
  });

  it('adds the 16-byte one-shot tail on GBA MinMod and the 16-byte align on GBA DMA', () => {
    expect(sliceKitFit(P.GBA_MINMOD, 0, compo(33554432, 1), [10, 10])?.needed).toBe(52);
    expect(sliceKitFit(P.GBA_DMA, 0, compo(33554432, 0), [10, 10])?.needed).toBe(32);
  });

  it('places SegaPCM samples to end on a 256-byte page', () => {
    // 16 bytes at 0: placed at 256 - 16 = 240, ends at 256.
    expect(sliceKitFit(P.SEGAPCM, 0, compo(65536, 0), [16])?.needed).toBe(256);
  });

  it('follows the K007232 and GA20 loaded test, which counts the length twice', () => {
    expect(fits(P.GA20, compo(1048576, 1048576 - 100), [48])).toBe(true);
    expect(fits(P.GA20, compo(1048576, 1048576 - 100), [49])).toBe(false);
    expect(fits(P.K007232, compo(16777216, 16777216 - 100), [48])).toBe(true);
    expect(fits(P.K007232, compo(16777216, 16777216 - 100), [49])).toBe(false);
  });

  it('pages X1-010 samples to 4 KB and Supervision samples to 32 bytes of 4-bit', () => {
    expect(sliceKitFit(P.X1_010, 0, compo(1048576, 256), [1])?.needed).toBe(4096);
    expect(sliceKitFit(P.SUPERVISION, 0, compo(65536, 0), [2])?.needed).toBe(32);
  });

  it('keeps 128 bytes free at the ES5506 top and stores 16-bit', () => {
    // memPos 16777216 - 128 - 200; 100 frames = 200 bytes reaches the guard: refused.
    const used = 16777216 - 128 - 200 + 256;
    expect(fits(P.ES5506, compo(16777216, used), [100])).toBe(false);
    expect(fits(P.ES5506, compo(16777216, used), [99])).toBe(true);
  });

  it('adds a 4-byte SNES directory entry per slice and stops at 0xF800', () => {
    // 16 frames = 9 BRR bytes + 4 directory bytes.
    expect(fits(P.SNES, compo(65536, 0xf800 - 13), [16])).toBe(true);
    expect(fits(P.SNES, compo(65536, 0xf800 - 12), [16])).toBe(false);
  });

  it('refuses MSM6295 slices past its 128 samples', () => {
    const entries: Entries = [{ type: 3, name: 'Sample', asset: 125, begin: 1024, end: 1100 }];
    expect(fits(P.MSM6295, compo(262144, 1356, entries), [10, 10])).toBe(true);
    expect(fits(P.MSM6295, compo(262144, 1356, entries), [10, 10, 10])).toBe(false);
  });

  it('does not check chips whose layout is not followed', () => {
    expect(sliceKitFit(P.NDS, 0, compo(4194304, 0), [100])).toBeNull();
  });

  it('refuses with chip, bytes needed and bytes free', () => {
    const fit = sliceKitFit(P.YM2610, DIV_INS_ADPCMA, compo(4096, 3584 + 256), [1024, 1024])!;
    const text = sliceMemoryRefusal('OPNB', 'ADPCM-A', fit, 2);
    expect(text).toContain('OPNB ADPCM-A');
    expect(text).toContain('need 1024 bytes');
    expect(text).toContain('only 512 of 4096 bytes are free');
  });
  it('refuses a NES DPCM slice longer than the 4081 bytes $4013 can play (nes.cpp clamps the length to 255)', () => {
    // 32648 frames -> 1+4080 = 4081 bytes (cap); one frame more -> 4097, the next DPCM length.
    expect(fits(P.NES, compo(262144, 0), [32648])).toBe(true);
    const fit = sliceKitFit(P.NES, 0, compo(262144, 0), [100, 32649]);
    expect(fit?.ok).toBe(false);
    expect(fit?.tooLong).toEqual({ slice: 2, bytes: 4097, cap: 4081 });
    expect(sliceMemoryRefusal('NES', 'DPCM', fit!, 2)).toBe(
      'Slice 2 needs 4097 bytes, but NES plays at most 4081 bytes per sample. Use more or shorter slices.');
  });

  // [chip, platform, insType, compo, frames at the cap, bytes one frame more takes, cap]; source in furnaceSliceMemory.ts.
  it.each([
    ['SegaPCM', P.SEGAPCM, 0, compo(2097152, 0), 65279, 65280, 65279],
    ['K007232', P.K007232, 0, compo(16777216, 0), 131070, 131071, 131070],
    ['banked X1-010', P.X1_010, 0, compo(16777216, 256), 131072, 131073, 131072],
    ['Supervision', P.SUPERVISION, 0, compo(65536, 0), 8161, 4081, 4080],
    ['ES5506', P.ES5506, 0, compo(16777216, 256), 2097088, 4194178, 4194176],
    ['YM2608 ADPCM-B', P.YM2608, 0, compo(2097152, 256), 524288, 262400, 262144],
    ['YM2610 ADPCM-A', P.YM2610, DIV_INS_ADPCMA, compo(16777216, 256), 2097152, 1048832, 1048576],
    ['banked MSM6295', P.MSM6295, 0, compo(16777216, 0), 129024, 64513, 64512],
    ['C140', P.C140, 0, compo(16777216, 0), 65534, 131070, 131068],
    ['C219', P.C219, 0, compo(16777216, 0), 131068, 131069, 131068],
    ['QSound', P.QSOUND, 0, compo(16777216, 0), 65520, 65521, 65520],
    ['K053260', P.K053260, 0, compo(2097152, 0), 65535, 65536, 65535],
    ['MultiPCM', P.MULTIPCM, 0, compo(2097152, 0x1800), 65534, 65536, 65535],
    ['OPL4', P.OPL4, 0, compo(2097152, 0x1800), 65534, 131072, 131070],
  ] as const)('caps one %s slice at what renderSamples loads whole', (chip, platform, insType, c, atCap, bytes, cap) => {
    expect(sliceKitFit(platform, insType, c, [atCap])?.tooLong).toBeUndefined();
    expect(fits(platform, c, [atCap], insType)).toBe(true);
    const fit = sliceKitFit(platform, insType, c, [10, atCap + 1])!;
    expect(fit.ok).toBe(false);
    expect(fit.tooLong).toEqual({ slice: 2, bytes, cap });
    expect(sliceMemoryRefusal(chip, 'Sample ROM', fit, 2)).toBe(
      `Slice 2 needs ${bytes} bytes, but ${chip} plays at most ${cap} bytes per sample. Use more or shorter slices.`);
  });

  // Whole-kit memory: the last slice ends at the limit, one more frame goes past it (16-bit chips: two bytes).
  it('fills C140 and C219 memory up to one byte below the top, C219 lengths rounded to even (c140.cpp)', () => {
    // memPos 100 below the 2 MB top: 47 frames = 94+4 bytes fit, 48 = 100 reach the top.
    expect(fits(P.C140, compo(2097152, 2097152 - 100 + 256), [47])).toBe(true);
    expect(fits(P.C140, compo(2097152, 2097152 - 100 + 256), [48])).toBe(false);
    // 94 frames = 98 bytes fit; 95 = 99, rounded to 100, reach the 512 KB top.
    expect(fits(P.C219, compo(524288, 524288 - 100 + 256), [94])).toBe(true);
    expect(fits(P.C219, compo(524288, 524288 - 100 + 256), [95])).toBe(false);
  });

  it('moves a C140 slice that would cross a 128 KB bank to the next bank', () => {
    expect(sliceKitFit(P.C140, 0, compo(2097152, 0x1ff00 + 256), [126])?.needed).toBe(0x100 + 256);
  });

  it('refuses a QSound kit whose PCM growth pushes the song ADPCM copies past the 16 MB ROM (qsound.cpp)', () => {
    // PCM 0..1000 (next PCM at 1016); ADPCM from bank 1: 254 full 64 KB copies, then the slice's in bank 255.
    const entries: Entries = [{ type: 3, name: 'PCM', asset: 0, begin: 0, end: 1000 }];
    for (let b = 1; b < 255; b++) entries.push({ type: 4, name: 'ADPCM', asset: b, begin: b * 0x10000, end: (b + 1) * 0x10000 });
    const c = compo(16777216, 0xff0000 + 256, entries);
    // 64504 frames: PCM ends 1016+64504+16 = 0x10000, ADPCM still starts in bank 1.
    expect(fits(P.QSOUND, c, [64504])).toBe(true);
    // One frame more: ADPCM starts in bank 2 and the last song copy reaches the top.
    expect(fits(P.QSOUND, c, [64505])).toBe(false);
  });

  it('refuses a K053260 slice that leaves no byte for its silent end byte (k053260.cpp)', () => {
    expect(fits(P.K053260, compo(2097152, 2097152 - 100), [99])).toBe(true);
    expect(fits(P.K053260, compo(2097152, 2097152 - 100), [100])).toBe(false);
  });

  it('fills MultiPCM and OPL4 memory up to the top (multipcm.cpp, opl.cpp)', () => {
    // MultiPCM: frames+1 bytes. OPL4 16-bit: 2*frames+2 bytes.
    expect(fits(P.MULTIPCM, compo(2097152, 2097152 - 100 + 256), [99])).toBe(true);
    expect(fits(P.MULTIPCM, compo(2097152, 2097152 - 100 + 256), [100])).toBe(false);
    expect(fits(P.OPL4, compo(2097152, 2097152 - 100 + 256), [49])).toBe(true);
    expect(fits(P.OPL4, compo(2097152, 2097152 - 100 + 256), [50])).toBe(false);
  });

  it('starts MultiPCM slices at 0x1800 when the song has no samples (compo.used still 0)', () => {
    expect(fits(P.MULTIPCM, compo(0x1800 + 100, 0), [99])).toBe(true);
    expect(fits(P.MULTIPCM, compo(0x1800 + 100, 0), [100])).toBe(false);
  });

  it('holds 128 OPL4 samples with PCM in RAM, 512 without', () => {
    const inRam: Entries = [{ type: 2, name: 'ROM data', asset: 0, begin: 0, end: 0x200000 },
      { type: 3, name: 'Sample', asset: 126, begin: 0x200600, end: 0x200700 }];
    expect(fits(P.OPL4, compo(0x400000, 0x200800, inRam), [10])).toBe(true);
    expect(fits(P.OPL4, compo(0x400000, 0x200800, inRam), [10, 10])).toBe(false);
    expect(fits(P.OPL4, compo(0x400000, 0x200800, inRam.slice(1)), [10, 10])).toBe(true);
  });

  it('fills banked MSM6295 memory up to one byte below the top (msm6295.cpp)', () => {
    // 4-bit: (frames+1)/2 bytes; memPos 100 below the 16 MB top.
    expect(fits(P.MSM6295, compo(16777216, 16777216 - 100 + 256), [198])).toBe(true);
    expect(fits(P.MSM6295, compo(16777216, 16777216 - 100 + 256), [199])).toBe(false);
  });

  it('starts a banked MSM6295 slice in the next bank after 32 phrases', () => {
    const phrases = (count: number): Entries => Array.from({ length: count }, (_, i) =>
      ({ type: 3, name: 'Sample', asset: i, begin: 0x10400 + i * 16, end: 0x10410 + i * 16 }));
    // 31 phrases in bank 1: the slice is the 32nd there. 32: it goes to 0x20400, past bank 2's phrase table.
    expect(sliceKitFit(P.MSM6295, 0, compo(16777216, 0x10400 + 31 * 16 + 256, phrases(31)), [2])?.needed).toBe(1);
    expect(sliceKitFit(P.MSM6295, 0, compo(16777216, 0x10400 + 32 * 16 + 256, phrases(32)), [2])?.needed)
      .toBe(0x20401 - (0x10400 + 32 * 16));
  });

  it('leaves an unbanked X1-010 slice uncapped (the 1 MB memory check covers it)', () => {
    expect(fits(P.X1_010, compo(1048576, 256), [131073])).toBe(true);
  });
});
