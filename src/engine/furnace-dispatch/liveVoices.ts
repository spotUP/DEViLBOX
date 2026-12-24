/**
 * Which chip channel a live note (keyboard, MIDI) takes when another live instrument already holds one on its channel.
 *
 * Every instrument has one home channel (chipChannelFor). Two instruments of one chip often share it, and a key on the
 * second replaced the note held on the first. The second now takes a free channel of the same kind. A channel of another
 * kind is never used, because the same key must always give the same sound (see chipChannel.ts).
 */
import { FurnaceDispatchPlatform as P } from './platforms';

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);
/** A four-operator OPL3 patch on an even channel below 12 also uses the next one (opl.cpp fourOp). */
const OPL3_PAIRS = [0, 2, 4, 6, 8, 10];

/**
 * Channels of a chip that play one patch alike, per kind. Measured 2026-12-24: one patch and one note on each channel gave
 * the same level and pitch (Yamaha FM: the same pitch, and the channels are one type in Furnace's sysDef.cpp).
 * shortcut: a chip not listed keeps one live voice; measure its channels before adding it. Left out on purpose: VIC-20 (the
 * channels have different ranges), PV-1000 (levels differ), MSM5232 (channels of a group share their settings), MultiPCM (silent when measured), the
 * YM2608 rhythm channels (each is one fixed drum), and channel 3 of the SAA1099 (silent when measured).
 */
const ALIKE: Readonly<Record<number, readonly (readonly number[])[]>> = {
  [P.NES]: [[0, 1]], [P.GB]: [[0, 1]], [P.SMS]: [range(0, 2)], [P.MMC5]: [[0, 1]], [P.VRC6]: [[0, 1]],
  [P.N163]: [range(0, 7)], [P.SNES]: [range(0, 7)], [P.PCE]: [range(0, 5)], [P.VBOY]: [range(0, 4)],
  [P.LYNX]: [range(0, 3)], [P.SWAN]: [range(0, 3)], [P.GBA_DMA]: [[0, 1]], [P.NDS]: [range(0, 7), range(8, 13)],
  [P.C64_6581]: [range(0, 2)], [P.C64_8580]: [range(0, 2)], [P.SID3]: [range(0, 5)],
  [P.AY]: [range(0, 2)], [P.AY8930]: [range(0, 2)], [P.SAA1099]: [[0, 1, 2, 4, 5]], [P.TED]: [[0, 1]],
  [P.VERA]: [range(0, 15)], [P.SCC]: [range(0, 4)], [P.TIA]: [[0, 1]], [P.AMIGA]: [range(0, 3)],
  [P.SFX_BEEPER]: [range(0, 5)], [P.POKEY]: [range(0, 3)], [P.DAVE]: [range(0, 2)], [P.SOUND_UNIT]: [range(0, 7)],
  [P.POWERNOISE]: [range(0, 2)], [P.NAMCO]: [range(0, 2)], [P.BUBSYS_WSG]: [[0, 1]], [P.SM8521]: [[0, 1]],
  [P.T6W28]: [range(0, 2)], [P.SUPERVISION]: [[0, 1]], [P.X1_010]: [range(0, 15)],
  [P.SEGAPCM]: [range(0, 15)], [P.QSOUND]: [range(0, 15)], [P.ES5506]: [range(0, 31)], [P.RF5C68]: [range(0, 7)],
  [P.C140]: [range(0, 23)], [P.K007232]: [[0, 1]], [P.UPD1771C]: [range(0, 2)], [P.K053260]: [range(0, 3)], [P.GA20]: [range(0, 3)],
  [P.MSM6295]: [range(0, 3)], [P.YMZ280B]: [range(0, 7)],
  [P.GENESIS]: [range(0, 5)], [P.YM2612]: [range(0, 5)], [P.ARCADE]: [range(0, 7)], [P.YM2151]: [range(0, 7)],
  [P.OPZ]: [range(0, 7)], [P.OPLL]: [range(0, 8)], [P.VRC7]: [range(0, 5)], [P.ESFM]: [range(0, 17)],
  [P.OPL3]: [OPL3_PAIRS], [P.OPL4]: [OPL3_PAIRS], [P.Y8950]: [range(0, 8)],
  [P.YM2203]: [range(0, 2), range(3, 5)], [P.YM2608]: [range(0, 5), range(6, 8)],
  [P.YM2610]: [range(0, 3), range(4, 6), range(7, 12)], [P.YM2610B]: [range(0, 5), range(6, 8), range(9, 14)],
};

/** The channels a live note with this home channel may use, the home channel first. */
export function alikeChannels(platform: number, home: number, channelCount: number): number[] {
  const kind = ALIKE[platform]?.find((channels) => channels.includes(home)) ?? [];
  return [home, ...kind.filter((c) => c !== home && c < channelCount)];
}

/** Which instrument holds a live note on a chip channel, by chip key and channel. */
const holders = new Map<string, object>();
const id = (chip: number, chan: number): string => `${chip}:${chan}`;

export const liveHolder = (chip: number, chan: number): object | undefined => holders.get(id(chip, chan));
export const holdLive = (chip: number, chan: number, synth: object): void => { holders.set(id(chip, chan), synth); };
export function letLiveGo(chip: number, chan: number, synth: object): void {
  if (liveHolder(chip, chan) === synth) holders.delete(id(chip, chan));
}

/** The channel for this synth's next live note: the one it holds already, else the first free one, else its home channel. */
export function liveChannelFor(chip: number, channels: readonly number[], synth: object): number {
  return channels.find((c) => liveHolder(chip, c) === synth)
    ?? channels.find((c) => liveHolder(chip, c) === undefined)
    ?? channels[0];
}
