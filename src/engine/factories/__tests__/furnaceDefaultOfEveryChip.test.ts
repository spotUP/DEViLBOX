/** A new Furnace instrument without a preset showed another chip's panel (SID3, Lynx, VRC7): it had no default of its own. */
import { describe, expect, it } from 'vitest';
import { ALL_SYNTH_TYPES } from '@constants/synthCategories';
import { SYNTH_TO_DISPATCH } from '@engine/furnace-dispatch/synthPlatforms';
import { FURNACE_CHIP_PRESETS } from '@constants/furnaceChipPresets';
import { SID_PRESET_BANKS } from '@constants/factoryPresets/sidPresets';
import { resolveInsType } from '@lib/export/FurnaceInstrumentEncoder';
import { buildInstrumentConfig } from '@stores/useInstrumentStore';
import { getDefaultFurnaceConfig } from '../furnaceDefaultConfig';

const creatable = [...new Set([...ALL_SYNTH_TYPES.filter((t) => t.startsWith('Furnace')), ...Object.keys(SYNTH_TO_DISPATCH)])];

describe('the default of a Furnace chip instrument', () => {
  it('exists for every type a user can create', () => {
    expect(creatable.length).toBeGreaterThan(70);
    expect(creatable.filter((t) => !getDefaultFurnaceConfig(t))).toEqual([]);
  });

  it('has the chip number of the factory presets', () => {
    const presets = [...FURNACE_CHIP_PRESETS, ...SID_PRESET_BANKS.FurnaceSID3];
    for (const synthType of ['FurnaceSID3', 'FurnaceLynx', 'FurnaceVRC7']) {
      const numbers = new Set(presets.filter((p) => p.synthType === synthType).map((p) => p.furnace?.chipType));
      expect([...numbers], synthType).toEqual([getDefaultFurnaceConfig(synthType)?.chipType]);
    }
  });

  it('is written as the instrument type of the chip', () => {
    const types = ['FurnaceSID3', 'FurnaceLynx', 'FurnaceVRC7'].map((t) => resolveInsType(getDefaultFurnaceConfig(t)!));
    expect(types).toEqual([66, 23, 13]);
  });

  it('gives a new SID3 its record and leaves a saved patch without one alone', () => {
    expect(buildInstrumentConfig(7, { synthType: 'FurnaceSID3' }).furnace?.sid3?.sawOn).toBe(true);
    const macros = [{ code: 3, type: 0, data: [4], loop: -1, release: -1, mode: 0 }];
    const saved = buildInstrumentConfig(7, { synthType: 'FurnaceSID3', furnace: { ...getDefaultFurnaceConfig('FurnaceSID3')!, sid3: undefined, macros } });
    expect(saved.furnace?.sid3).toBeUndefined();
    expect(saved.furnace?.macros).toEqual(macros);
  });
});
