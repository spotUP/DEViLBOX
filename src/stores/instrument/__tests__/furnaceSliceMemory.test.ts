/**
 * A Furnace slice kit is refused before it is written when its slices do not fit the chip's sample
 * memory (Furnace's own capacity/use from getMemCompo), with the numbers in the reason.
 */
import { describe, it, expect } from 'vitest';
import { sliceChipBytes, sliceMemoryRefusal } from '../furnaceSliceMemory';
import { FurnaceDispatchPlatform as P } from '@engine/furnace-dispatch/platforms';
import { DIV_INS_ADPCMA, DIV_INS_ADPCMB } from '@/lib/export/FurnaceInstrumentEncoder';
import type { FurnaceMemCompo } from '@lib/export/dispatchRegCapture';

const compo = (capacity: number, used: number): FurnaceMemCompo => ({ name: 'ADPCM-A', capacity, used, entries: [] });

describe('Furnace slice memory', () => {
  it('counts chip bytes at the depth and padding the chip renders', () => {
    // ADPCM-A: 4-bit, each sample padded to 256 bytes.
    expect(sliceChipBytes(P.YM2610, DIV_INS_ADPCMA, [1000, 600])).toBe(512 + 512);
    expect(sliceChipBytes(P.YM2610, DIV_INS_ADPCMB, [513])).toBe(512);
    // BRR: 9 bytes per 16 frames.
    expect(sliceChipBytes(P.SNES, 0, [17])).toBe(18);
    expect(sliceChipBytes(P.AMIGA, 0, [100, 50])).toBe(150);
    // A chip that keeps each sample's own depth is not checked.
    expect(sliceChipBytes(P.NDS, 0, [100])).toBeNull();
  });

  it('lets slices that fit through', () => {
    expect(sliceMemoryRefusal('OPNB', compo(4096, 3072), 1024, 2)).toBeNull();
  });

  it('refuses slices that do not fit, naming chip, bytes needed and bytes free', () => {
    const text = sliceMemoryRefusal('OPNB', compo(4096, 3584), 1024, 2);
    expect(text).toContain('OPNB ADPCM-A');
    expect(text).toContain('need 1024 bytes');
    expect(text).toContain('only 512 of 4096 bytes are free');
  });

  it('uses the sample area top over the compo capacity (SNES)', () => {
    expect(sliceMemoryRefusal('SNES', compo(65536, 0xf000), 4096, 1, 0xf800)).toContain('only 2048 of 63488');
  });
});
