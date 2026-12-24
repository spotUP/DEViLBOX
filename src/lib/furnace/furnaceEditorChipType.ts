import { getDefaultFurnaceConfig } from '@engine/factories/furnaceDefaultConfig';
import { FURNACE_TYPE_MAP } from '@lib/import/formats/FurnaceSongParser';

/** FM chips, as DEViLBOX chip ids and as Furnace instrument types: both occur in `FurnaceConfig.chipType`. */
const FM_CHIP_IDS = new Set([0, 1, 2, 11, 13, 14, 22, 23, 26, 47, 48, 49]);
const FM_INSTRUMENT_TYPES = new Set([1, 13, 14, 19, 32, 33, 55]);

/**
 * The chip whose controls the editor shows. A loaded .fui holds Furnace's instrument type in `chipType` (14 is OPL
 * there, OPNB here), so an instrument on a chip synth takes the chip of that synth, the one that plays it.
 */
export function furnaceEditorChipType(synthType: string | undefined, chipType: number): number {
  const own = synthType === 'FurnaceVRC7' ? 11 : synthType && getDefaultFurnaceConfig(synthType)?.chipType;
  if (typeof own !== 'number') return chipType;
  if (FM_CHIP_IDS.has(own)) return FM_CHIP_IDS.has(chipType) || FM_INSTRUMENT_TYPES.has(chipType) ? own : chipType;
  return FURNACE_TYPE_MAP[chipType] === synthType ? own : chipType;
}
