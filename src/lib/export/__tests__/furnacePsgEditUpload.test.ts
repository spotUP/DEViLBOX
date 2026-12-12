/**
 * Owner FAIL 2026-12-12 (Quartet PSG, horror zombies from crypt.sqt): no synth-editor edit on a
 * FurnaceAY instrument changed the sound. Every PSG config built on DEFAULT_FURNACE carries
 * operators, and FurnaceDispatchSynth skipped any upload with operators on a non-FM platform, so
 * the chip kept initPlatform's default instrument. The gate now asks the instrument type.
 */
import { describe, it, expect } from 'vitest';
import { DEFAULT_FURNACE } from '@typedefs/instrument/defaults';
import { getDefaultFurnaceConfig } from '@engine/factories/furnaceDefaultConfig';
import { encodeFurnaceInstrument, isFmInstrumentConfig, resolveInsType, DIV_INS_AY } from '../FurnaceInstrumentEncoder';
import type { FurnaceConfig } from '@typedefs/instrument';

const quartetLike = (vol: number[]): FurnaceConfig => ({
  ...DEFAULT_FURNACE, chipType: 6, ops: 2,
  macros: [{ code: 0, type: 0, data: vol, loop: -1, release: -1, mode: 0 }],
} as FurnaceConfig);

describe('AY instrument edits reach the chip', () => {
  it('a Quartet AY instrument with default operators is not an FM voice, so its upload is not skipped', () => {
    const cfg = quartetLike([14, 10, 6, 2]);
    expect(cfg.operators.length).toBeGreaterThan(0);
    expect(isFmInstrumentConfig(cfg)).toBe(false);
  });

  it('a standalone FurnaceAY encodes as an AY instrument (not VRC6) and is uploaded', () => {
    const cfg = getDefaultFurnaceConfig('FurnaceAY')!;
    expect(resolveInsType(cfg)).toBe(DIV_INS_AY);
    expect(isFmInstrumentConfig(cfg)).toBe(false);
  });

  it('an editor volume-macro change changes the uploaded instrument bytes', () => {
    const before = encodeFurnaceInstrument(quartetLike([14, 10, 6, 2]));
    const after = encodeFurnaceInstrument(quartetLike([0]));
    expect(Buffer.from(after).equals(Buffer.from(before))).toBe(false);
  });

  it('an FM config on an FM type is still an FM voice', () => {
    expect(isFmInstrumentConfig(getDefaultFurnaceConfig('FurnaceOPN')!)).toBe(true);
  });
});
