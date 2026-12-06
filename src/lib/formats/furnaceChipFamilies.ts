/**
 * Furnace chip id (FurnaceDispatchPlatform value, as in furnaceNative.chipIds)
 * to the sound-source families it drives. Feeds songCapabilities so a Furnace
 * song reports e.g. 'fm' only when one of its chips has FM operators.
 *
 * A chip not in the table is unknown: the whole song then counts as
 * unrestricted (plan §13 answer 3: unknown shows everything).
 */
import { FurnaceDispatchPlatform as P } from '@/engine/furnace-dispatch/platforms';
import type { ChipFamily } from './EditableFormatRegistry';

const ENTRIES: Array<[ChipFamily[], number[]]> = [
  [['fm'], [P.YM2151, P.OPZ, P.VRC7, P.OPL, P.OPL2, P.OPL3, P.OPL_DRUMS, P.OPL2_DRUMS, P.OPL3_DRUMS, P.OPLL, P.OPLL_DRUMS, P.ESFM]],
  [['fm', 'pcm'], [P.YMU759, P.ARCADE, P.YM2612, P.YM2612_EXT, P.YM2612_DUALPCM, P.YM2612_DUALPCM_EXT, P.YM2612_CSM, P.Y8950, P.Y8950_DRUMS, P.OPL4, P.OPL4_DRUMS]],
  [['fm', 'psg'], [P.SMS_OPLL, P.YM2203, P.YM2203_EXT, P.YM2203_CSM]],
  [['fm', 'psg', 'pcm'], [P.GENESIS, P.GENESIS_EXT, P.NES_VRC7, P.YM2608, P.YM2608_EXT, P.YM2608_CSM, P.YM2610, P.YM2610_EXT, P.YM2610_CRAP, P.YM2610_CRAP_EXT, P.YM2610_CSM, P.YM2610B, P.YM2610B_EXT, P.YM2610B_CSM]],
  [['psg'], [P.SMS, P.LYNX, P.POKEMINI, P.TIA, P.POKEY, P.PET, P.VIC20, P.TED, P.VRC6, P.AY8910, P.AY8930, P.SAA1099, P.T6W28, P.PCSPKR, P.PONG, P.PV1000, P.MSM5232, P.DAVE, P.BIFURCATOR, P.POWERNOISE, P.SFX_BEEPER, P.SFX_BEEPER_QUADTONE, P.SUPERVISION, P.UPD1771C]],
  [['psg', 'pcm'], [P.NES, P.MMC5, P._5E01, P.NDS, P.VERA, P.SOUND_UNIT]],
  [['psg', 'wavetable'], [P.GB, P.SM8521]],
  [['psg', 'pcm', 'wavetable'], [P.NES_FDS]],
  [['wavetable'], [P.FDS, P.N163, P.VBOY, P.SCC, P.SCC_PLUS, P.NAMCO, P.NAMCO_15XX, P.NAMCO_CUS30, P.BUBSYS_WSG]],
  [['wavetable', 'pcm'], [P.PCE, P.SWAN, P.X1_010]],
  [['pcm'], [P.SNES, P.AMIGA, P.SEGAPCM, P.SEGAPCM_COMPAT, P.MULTIPCM, P.QSOUND, P.RF5C68, P.PCM_DAC, P.ES5506, P.K007232, P.K053260, P.GA20, P.C140, P.C219, P.YMZ280B, P.MSM6258, P.MSM6295, P.GBA_DMA, P.GBA_MINMOD]],
  [['sid'], [P.C64_6581, P.C64_8580, P.SID2, P.SID3]],
  [['sid', 'pcm'], [P.C64_PCM]],
];

export const FURNACE_CHIP_FAMILIES: ReadonlyMap<number, readonly ChipFamily[]> =
  new Map(ENTRIES.flatMap(([fams, ids]) => ids.map((id) => [id, fams] as const)));

/** Families the song's chips drive; null when there are no chips or any chip is unknown. */
export function furnaceChipFamilies(chipIds: readonly number[] | null | undefined): ChipFamily[] | null {
  if (!chipIds?.length) return null;
  const out = new Set<ChipFamily>();
  for (const id of chipIds) {
    const fams = FURNACE_CHIP_FAMILIES.get(id);
    if (!fams) return null;
    fams.forEach((f) => out.add(f));
  }
  return [...out];
}
