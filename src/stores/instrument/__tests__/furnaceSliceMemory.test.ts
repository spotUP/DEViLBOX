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

  it('leaves an unbanked X1-010 slice uncapped (the 1 MB memory check covers it)', () => {
    expect(fits(P.X1_010, compo(1048576, 256), [131073])).toBe(true);
  });
});
