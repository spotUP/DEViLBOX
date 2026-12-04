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
 * `mode`: the voice's instrument switches the channel (`modeChans`, absent = every channel) between its sample
 * and another mode at note-on: 'sample' plays the sample only when the instrument is DIV_INS_AMIGA or has
 * Use Sample on; 'noWave' plays a wavetable instead when the instrument has Use Wavetable on (sampleModeRefusal).
 * The verified source line of each entry is in the comment beside it.
 */
import { FurnaceDispatchPlatform as P } from './platforms';

export interface SamplePositionRule {
  chans?: readonly number[]; unitsPerFrame?: number; gridSteps?: number; mode?: 'sample' | 'noWave'; modeChans?: readonly number[];
}

/** The instrument fields of the voice the chip plays: Furnace DivInstrumentType and the amiga block's Use Sample / Use Wavetable. */
export interface SampleModeVoice { type: number; useSample: boolean; useWave: boolean }

/** DivInstrumentType DIV_INS_AMIGA (instrument.h:41): a sample instrument on every chip that has a mode switch. */
const DIV_INS_AMIGA = 4;
const SAMPLE = { mode: 'sample' } as const, NO_WAVE = { mode: 'noWave' } as const;

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
/** genesis.cpp:1300 moves the position to the DAC channel (5); genesisext.cpp:75 maps ext channel 8+ to 5+. */
const DAC = { chans: [5] }, DAC_EXT = { chans: [8] };

const RULES: ReadonlyMap<number, SamplePositionRule> = new Map<number, SamplePositionRule>([
  [P.AMIGA, NO_WAVE], // amiga.cpp:757, start = audPos & ~1 frames (:521); :622 useWave plays a wavetable
  [P.AY8910, SAMPLE], [P.AY8930, SAMPLE], // ay.cpp:934 / ay8930.cpp:751, dac.pos frames; DAC mode ay.cpp:687 / ay8930.cpp:510
  [P.C140, { unitsPerFrame: 2 }], // c140.cpp:260 start += audPos >> 1, C140 addresses count frames (one word each)
  [P.C219, {}], // c140.cpp:260, C219 words hold 2 frames, so audPos >> 1 words = audPos frames
  [P.DAVE, { chans: [4, 5] }], // dave.cpp:474 `if (c.chan<4) break`
  [P.ES5506, {}], // es5506.cpp:787 nextPos << 11 frames
  [P.GA20, {}], [P.GBA_DMA, NO_WAVE], [P.GBA_MINMOD, NO_WAVE], // ga20.cpp:193, gbadma.cpp:61, gbaminmod.cpp:331 frames; useWave gbadma.cpp:207, gbaminmod.cpp:387
  [P.GENESIS, DAC], [P.YM2612, DAC], [P.GENESIS_EXT, DAC_EXT], [P.YM2612_EXT, DAC_EXT], [P.YM2612_CSM, DAC_EXT],
  [P.YM2612_DUALPCM, { chans: [5, 6] }], [P.YM2612_DUALPCM_EXT, { chans: [8, 9] }], // genesis.cpp:1300 keeps chan 6
  [P.K007232, {}], [P.K053260, {}], // k007232.cpp:226 frames; k053260.cpp:167 halves for ADPCM itself
  [P.LYNX, SAMPLE], // lynx.cpp:459 samplePos frames; :315 pcm from the instrument
  [P.MMC5, { chans: [2] }], // mmc5.cpp:301 `if (c.chan!=2) break`
  [P.NDS, { mode: 'sample', modeChans: range(8, 15) }], // nds.cpp:233-235 converts frames per depth; :312 chans 0-7 always PCM
  // nes.cpp:759 DPCM channel only; :441 address += dacPos >> 3 bytes, :458 writes it >> 6 (64 bytes = 512 frames)
  [P.NES, { chans: [4], gridSteps: 2 }], [P._5E01, { chans: [4], gridSteps: 2 }],
  [P.PCE, SAMPLE], [P.PCM_DAC, NO_WAVE], // pce.cpp:661, pcmdac.cpp:486 frames; DAC mode pce.cpp:430, useWave pcmdac.cpp:349
  // qsound.cpp:410 PCM channels add frames; :416 ADPCM channels 16-18 add bytes of 4-bit data the 8-bit voice does not have
  [P.QSOUND, { chans: range(0, 15) }],
  [P.RF5C68, {}], [P.SEGAPCM, {}], [P.SEGAPCM_COMPAT, {}], // rf5c68.cpp:159, segapcm.cpp:147 frames
  [P.SID3, { chans: [6] }], // sid3.cpp:108-123 only chan[SID3_NUM_CHANNELS - 1] plays dacPos
  [P.SNES, {}], // snes.cpp:232 start += audPos / 16 * 9: frames, BRR block of 16
  [P.SOUND_UNIT, SAMPLE], // su.cpp:248 sampleOffSU + hasOffset, 8-bit bytes = frames; :289 pcm from the instrument
  [P.SUPERVISION, { chans: [2], unitsPerFrame: 0.5 }], // supervision.cpp:176 `i==2`, :187 bytes of 4-bit packed data
  [P.SWAN, { chans: [1], mode: 'sample' }], // swan.cpp:209 PCM on channel 1 only, :289 when the instrument is a sample one
  [P.VERA, { chans: [16] }], // vera.cpp:424 `if (c.chan!=16) break`
  [P.VRC6, { chans: [0, 1], mode: 'sample' }], // vrc6.cpp:58 PCM on the two pulse channels, :258 when the instrument is a sample one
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

/**
 * Why `voice` does not play its sample on channel `chan` of `platform` (a phrase after "its chip (X)"), or null when
 * it does or the chip has no mode switch there (RULES `mode`).
 */
export function sampleModeRefusal(platform: number, chan: number, voice: SampleModeVoice): string | null {
  const rule = RULES.get(platform);
  if (!rule?.mode || (rule.modeChans && !rule.modeChans.includes(chan))) return null;
  if (rule.mode === 'sample' && voice.type !== DIV_INS_AMIGA && !voice.useSample) return 'plays the voice as a tone, not a sample: its Use Sample is off';
  if (rule.mode === 'noWave' && voice.useWave) return 'plays the voice as a wavetable, not a sample: its Use Wavetable is on';
  return null;
}

/** The platform's name in FurnaceDispatchPlatform ("YM2610"), for messages. */
export function platformName(platform: number): string {
  return Object.entries(P).find(([, id]) => id === platform)?.[0].replace(/^_/, '') ?? `chip ${platform}`;
}
