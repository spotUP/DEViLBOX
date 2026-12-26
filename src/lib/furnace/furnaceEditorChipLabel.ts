import { getDefaultFurnaceConfig } from '@engine/factories/furnaceDefaultConfig';
import { SYNTH_TO_DISPATCH } from '@engine/furnace-dispatch/synthPlatforms';
import { furnaceChipEntries } from '@/constants/synthCategories/furnaceChips';
import { FURNACE_CHIP_FAMILIES } from '@lib/formats/furnaceChipFamilies';

export type FurnaceChipCategory = 'FM' | 'PSG' | 'Wavetable' | 'PCM' | 'SID' | 'Other';

function categoryOf(synthType: string): FurnaceChipCategory {
  const families = FURNACE_CHIP_FAMILIES.get(SYNTH_TO_DISPATCH[synthType]) ?? [];
  if (families.includes('fm')) return 'FM';
  if (families.includes('sid')) return 'SID';
  // A chip with tone and wave channels (Game Boy, SM8521) counts as a tone chip.
  if (families.includes('psg')) return 'PSG';
  if (families.includes('wavetable')) return 'Wavetable';
  return families.includes('pcm') ? 'PCM' : 'Other';
}

/**
 * Name and kind of the chip the Furnace editor shows: the name from the instrument list, the kind from the chip
 * families. The instrument's own synth comes first, as two synths can share a chip id (SID3 and C64, VRC7 and OPLL).
 */
export function furnaceEditorChipLabel(synthType: string | undefined, chipType: number): { name: string; category: FurnaceChipCategory } {
  const plays = (type: string) => type !== 'Furnace' && getDefaultFurnaceConfig(type)?.chipType === chipType;
  const type = synthType && plays(synthType) ? synthType : Object.keys(furnaceChipEntries).find(plays);
  return type ? { name: furnaceChipEntries[type].name, category: categoryOf(type) } : { name: `Unknown Chip (${chipType})`, category: 'Other' };
}
