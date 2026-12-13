/**
 * Furnace AY-3-8910 / AY8930 chip clock from a chip's flag string.
 * Mirrors ay.cpp setFlags: customClock wins when above 0, else the clockSel table.
 * Every exporter that writes or retunes for an AY clock reads it here, never a fixed constant.
 */
import { parseChipFlags } from './snesDsp';
import { FurnaceDispatchPlatform } from '../../engine/furnace-dispatch/platforms';

const COLOR_NTSC = 315e6 / 88;
const COLOR_PAL = 4433618.75;

export const AY_CLOCK_SEL = [COLOR_NTSC / 2, COLOR_PAL * 2 / 5, 1750000, 2000000, 1500000, 1000000, COLOR_NTSC / 4, COLOR_PAL * 3 / 8,
  COLOR_PAL * 3 / 16, COLOR_PAL / 4, 2097152, COLOR_NTSC, 3600000, 20000000 / 16, 1536000, 38400 * 13 * 4];

/** Clock in Hz. On AY8930, clockSel 15 is not in the table and falls back to the default. */
export function furnaceAyClock(chipFlags?: string, ay8930 = false): number {
  const f = parseChipFlags(chipFlags);
  const custom = Number(f.get('customClock') ?? 0);
  if (custom > 0) return custom;
  const sel = Number(f.get('clockSel') ?? 0);
  return (ay8930 && sel === 15 ? undefined : AY_CLOCK_SEL[sel]) ?? AY_CLOCK_SEL[0];
}

/** Clock of the first AY8910 in a native Furnace song, or undefined when the song has none. */
export function nativeAyClock(native?: { chipIds: number[]; chipFlags?: string[] } | null): number | undefined {
  const i = native?.chipIds.indexOf(FurnaceDispatchPlatform.AY8910) ?? -1;
  return i < 0 ? undefined : furnaceAyClock(native?.chipFlags?.[i]);
}
