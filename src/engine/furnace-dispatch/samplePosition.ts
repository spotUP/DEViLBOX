/**
 * Furnace chips whose dispatch handles DIV_CMD_SAMPLE_POS (effects 90xx-92xx, "set sample position").
 * Pure: no Tone, no runtime engine.
 *
 * Source: `case DIV_CMD_SAMPLE_POS` in third-party/furnace-master/src/engine/platform/*.cpp (29 files),
 * intersected with the platform sources furnace-wasm/CMakeLists.txt compiles (all 29 are compiled):
 * amiga ay ay8930 c140 dave es5506 ga20 gbadma gbaminmod genesis k007232 k053260 lynx mmc5 nds nes pce
 * pcmdac qsound rf5c68 segapcm sid3 snes su supervision swan vera vrc6 ymz280b. One file serves several
 * platform ids (genesis.cpp: every YM2612 flavour; c140.cpp: C140 and C219; nes.cpp: NES and 5E01;
 * segapcm.cpp: both SegaPCM layouts). The YM2610 family (Neo Geo) is not in the list.
 *
 * shortcut: per chip, not per channel (NES takes it on the DPCM channel only, Genesis moves it to the
 * DAC channel); add a channel test when a chop on a non-sample channel of these chips is reported silent.
 */
import { FurnaceDispatchPlatform as P } from './platforms';

const SAMPLE_POS_PLATFORMS: ReadonlySet<number> = new Set([
  P.AMIGA, P.AY8910, P.AY8930, P.C140, P.C219, P.DAVE, P.ES5506, P.GA20, P.GBA_DMA, P.GBA_MINMOD,
  P.GENESIS, P.GENESIS_EXT, P.YM2612, P.YM2612_EXT, P.YM2612_DUALPCM, P.YM2612_DUALPCM_EXT, P.YM2612_CSM,
  P.K007232, P.K053260, P.LYNX, P.MMC5, P.NDS, P.NES, P._5E01, P.PCE, P.PCM_DAC, P.QSOUND, P.RF5C68,
  P.SEGAPCM, P.SEGAPCM_COMPAT, P.SID3, P.SNES, P.SOUND_UNIT, P.SUPERVISION, P.SWAN, P.VERA, P.VRC6, P.YMZ280B,
]);

/** The chip plays a sample from a set position (Furnace 90xx-92xx). */
export function platformHonoursSamplePosition(platform: number): boolean {
  return SAMPLE_POS_PLATFORMS.has(platform);
}

/** The platform's name in FurnaceDispatchPlatform ("YM2610"), for messages. */
export function platformName(platform: number): string {
  return Object.entries(P).find(([, id]) => id === platform)?.[0].replace(/^_/, '') ?? `chip ${platform}`;
}
