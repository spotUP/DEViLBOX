/**
 * The whole Furnace patch a preset stands for. A preset names only what its sound needs, and the store merges updates
 * key by key: macros, chip blocks and the preview channel of the patch before it stayed in place under the new name.
 */
import type { FurnaceConfig } from '@typedefs/instrument';
import { DEFAULT_FURNACE } from '@typedefs/instrument';
import { getDefaultFurnaceConfig } from '@engine/factories/furnaceDefaultConfig';

/** Every setting of a patch, emptied. The instrument's place in its song (slot, chip) is not part of the patch. */
const EMPTY: Record<Exclude<keyof FurnaceConfig, 'furnaceIndex' | 'previewPlatform'>, undefined> = {
  chipType: undefined, rawBinaryData: undefined, previewChannel: undefined, divInsType: undefined,
  userSample: undefined, userSamples: undefined, algorithm: undefined, feedback: undefined, fms: undefined,
  ams: undefined, fms2: undefined, ams2: undefined, ops: undefined, opllPreset: undefined, block: undefined,
  fixedDrums: undefined, kickFreq: undefined, snareHatFreq: undefined, tomTopFreq: undefined, operators: undefined,
  macros: undefined, opMacros: undefined, opMacroArrays: undefined, wavetables: undefined, gb: undefined,
  c64: undefined, amiga: undefined, n163: undefined, fds: undefined, snes: undefined, esfm: undefined,
  es5506: undefined, multipcm: undefined, soundUnit: undefined, sid2: undefined, sid3: undefined, ws: undefined,
  x1BankSlot: undefined, powerNoiseOctave: undefined, nes: undefined, psg: undefined, pcm: undefined,
};

export function presetFurnace(synthType: string, furnace: Partial<FurnaceConfig>): FurnaceConfig {
  return { ...EMPTY, ...(getDefaultFurnaceConfig(synthType) ?? DEFAULT_FURNACE), ...furnace };
}
