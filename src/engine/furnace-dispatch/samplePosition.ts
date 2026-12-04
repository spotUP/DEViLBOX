/**
 * Furnace chips whose dispatch handles DIV_CMD_SAMPLE_POS (effects 90xx-92xx, "set sample position"),
 * per channel, with the unit the chip reads the position in. Pure: no Tone, no runtime engine.
 *
 * Source: `case DIV_CMD_SAMPLE_POS` in third-party/furnace-master/src/engine/platform/*.cpp (29 files),
 * intersected with the platform sources furnace-wasm/CMakeLists.txt compiles (all 29 are compiled):
 * amiga ay ay8930 c140 dave es5506 ga20 gbadma gbaminmod genesis k007232 k053260 lynx mmc5 nds nes pce
 * pcmdac qsound rf5c68 segapcm sid3 snes su supervision swan vera vrc6 ymz280b. One file serves several
 * platform ids (genesis.cpp: every YM2612 flavour; c140.cpp: C140 and C219; nes.cpp: NES and 5E01;
 * segapcm.cpp: both SegaPCM layouts). The YM2610 family (Neo Geo) is not in the list.
 *
 * `chans`: the chip's own channel indexes that play from the position (absent = every channel).
 * `unitsPerFrame`: position units per frame of the stored sample (absent = 1, the position is a frame).
 * `gridSteps`: the chip only lands on multiples of this many 256-unit steps (absent = 1).
 * The verified source line of each entry is in the comment beside it.
 *
 * shortcut: a mode the voice's instrument switches (AY / PCE / Lynx / VRC6 / Swan / SU DAC or PCM mode,
 * NDS channels 8-15 PCM, Amiga / GBA DMA / PCM DAC wavetable mode) is not read from TS state; the break is a
 * Furnace sample voice, which sets that mode on these chips. Read the instrument flags if a chop there stays silent.
 */
import { FurnaceDispatchPlatform as P } from './platforms';

export interface SamplePositionRule { chans?: readonly number[]; unitsPerFrame?: number; gridSteps?: number }

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
/** genesis.cpp:1300 moves the position to the DAC channel (5); genesisext.cpp:75 maps ext channel 8+ to 5+. */
const DAC = { chans: [5] }, DAC_EXT = { chans: [8] };

const RULES: ReadonlyMap<number, SamplePositionRule> = new Map<number, SamplePositionRule>([
  [P.AMIGA, {}], // amiga.cpp:757, start = audPos & ~1 frames (:521)
  [P.AY8910, {}], [P.AY8930, {}], // ay.cpp:934 / ay8930.cpp:751, dac.pos frames
  [P.C140, { unitsPerFrame: 2 }], // c140.cpp:260 start += audPos >> 1, C140 addresses count frames (one word each)
  [P.C219, {}], // c140.cpp:260, C219 words hold 2 frames, so audPos >> 1 words = audPos frames
  [P.DAVE, { chans: [4, 5] }], // dave.cpp:474 `if (c.chan<4) break`
  [P.ES5506, {}], // es5506.cpp:787 nextPos << 11 frames
  [P.GA20, {}], [P.GBA_DMA, {}], [P.GBA_MINMOD, {}], // ga20.cpp:193, gbadma.cpp:61, gbaminmod.cpp:331 frames
  [P.GENESIS, DAC], [P.YM2612, DAC], [P.GENESIS_EXT, DAC_EXT], [P.YM2612_EXT, DAC_EXT], [P.YM2612_CSM, DAC_EXT],
  [P.YM2612_DUALPCM, { chans: [5, 6] }], [P.YM2612_DUALPCM_EXT, { chans: [8, 9] }], // genesis.cpp:1300 keeps chan 6
  [P.K007232, {}], [P.K053260, {}], // k007232.cpp:226 frames; k053260.cpp:167 halves for ADPCM itself
  [P.LYNX, {}], // lynx.cpp:459 samplePos frames
  [P.MMC5, { chans: [2] }], // mmc5.cpp:301 `if (c.chan!=2) break`
  [P.NDS, {}], // nds.cpp:233-235 converts frames per depth
  // nes.cpp:759 DPCM channel only; :441 address += dacPos >> 3 bytes, :458 writes it >> 6 (64 bytes = 512 frames)
  [P.NES, { chans: [4], gridSteps: 2 }], [P._5E01, { chans: [4], gridSteps: 2 }],
  [P.PCE, {}], [P.PCM_DAC, {}], // pce.cpp:661, pcmdac.cpp:486 frames
  // qsound.cpp:410 PCM channels add frames; :416 ADPCM channels 16-18 add bytes of 4-bit data the 8-bit voice does not have
  [P.QSOUND, { chans: range(0, 15) }],
  [P.RF5C68, {}], [P.SEGAPCM, {}], [P.SEGAPCM_COMPAT, {}], // rf5c68.cpp:159, segapcm.cpp:147 frames
  [P.SID3, { chans: [6] }], // sid3.cpp:108-123 only chan[SID3_NUM_CHANNELS - 1] plays dacPos
  [P.SNES, {}], // snes.cpp:232 start += audPos / 16 * 9: frames, BRR block of 16
  [P.SOUND_UNIT, {}], // su.cpp:248 sampleOffSU + hasOffset, 8-bit bytes = frames
  [P.SUPERVISION, { chans: [2], unitsPerFrame: 0.5 }], // supervision.cpp:176 `i==2`, :187 bytes of 4-bit packed data
  [P.SWAN, { chans: [1] }], // swan.cpp:209 PCM on channel 1 only
  [P.VERA, { chans: [16] }], // vera.cpp:424 `if (c.chan!=16) break`
  [P.VRC6, { chans: [0, 1] }], // vrc6.cpp:58 PCM on the two pulse channels
  [P.YMZ280B, {}], // ymz280b.cpp:183-185 converts frames per depth
]);

/** The chip plays a sample from a set position (Furnace 90xx-92xx) on at least one channel. */
export function platformHonoursSamplePosition(platform: number): boolean {
  return RULES.has(platform);
}

/** How channel `chan` (the chip's own index) of `platform` reads the sample position, or null when it does not. */
export function samplePositionRule(platform: number, chan: number): Required<Pick<SamplePositionRule, 'unitsPerFrame' | 'gridSteps'>> | null {
  const rule = RULES.get(platform);
  if (!rule || (rule.chans && !rule.chans.includes(chan))) return null;
  return { unitsPerFrame: rule.unitsPerFrame ?? 1, gridSteps: rule.gridSteps ?? 1 };
}

/** The platform's name in FurnaceDispatchPlatform ("YM2610"), for messages. */
export function platformName(platform: number): string {
  return Object.entries(P).find(([, id]) => id === platform)?.[0].replace(/^_/, '') ?? `chip ${platform}`;
}
