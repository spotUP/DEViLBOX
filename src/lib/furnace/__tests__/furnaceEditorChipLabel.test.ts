/**
 * The Furnace editor called the MSM5232 "Unknown Chip (59)": its own name table stopped at chip 49. Every Furnace chip
 * in the instrument list now shows the name it has there.
 */
import { describe, expect, it } from 'vitest';
import { furnaceChipEntries } from '@/constants/synthCategories/furnaceChips';
import { getDefaultFurnaceConfig } from '@engine/factories/furnaceDefaultConfig';
import { furnaceEditorChipLabel } from '../furnaceEditorChipLabel';

const offered = Object.keys(furnaceChipEntries).filter((type) => type !== 'Furnace');

describe('the chip name in the Furnace editor', () => {
  it.each(offered)('%s has its name from the instrument list and a kind', (type) => {
    const chipType = getDefaultFurnaceConfig(type)?.chipType;
    expect(chipType).toBeDefined();
    const label = furnaceEditorChipLabel(type, chipType!);
    expect(label.name).toBe(furnaceChipEntries[type].name);
    expect(label.category).not.toBe('Other');
  });

  it('names a generic instrument after its chip id, and an id no chip has as unknown', () => {
    expect(furnaceEditorChipLabel('Furnace', 0)).toEqual({ name: 'Sega Genesis (YM2612)', category: 'FM' });
    expect(furnaceEditorChipLabel(undefined, 59)).toEqual({ name: 'MSM5232', category: 'PSG' });
    expect(furnaceEditorChipLabel(undefined, 999).name).toBe('Unknown Chip (999)');
  });

  it('counts the SID as a SID and the Lynx as a tone chip, not as sample chips', () => {
    expect(['FurnaceC64', 'FurnaceSID3', 'FurnaceLynx', 'FurnaceVRC6'].map((t) => furnaceEditorChipLabel(t, getDefaultFurnaceConfig(t)!.chipType).category)).toEqual(['SID', 'SID', 'PSG', 'PSG']);
  });
});
