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

/**
 * Clock in Hz that the song's period registers are written for. On AY8930, clockSel 15 is not in the table and falls
 * back to the default. ay.cpp CHIP_DIVIDER is 16 instead of 8 for a YM2149 with halfClock (chipType 1, SEL pin low) and
 * for the Sunsoft 5B (chipType 2): the chip divides its master clock by two, so the periods match half the clock.
 */
export function furnaceAyClock(chipFlags?: string, ay8930 = false): number {
  const f = parseChipFlags(chipFlags);
  const custom = Number(f.get('customClock') ?? 0);
  const sel = Number(f.get('clockSel') ?? 0);
  const master = custom > 0 ? custom : (ay8930 && sel === 15 ? undefined : AY_CLOCK_SEL[sel]) ?? AY_CLOCK_SEL[0];
  const chipType = ay8930 ? 0 : Number(f.get('chipType') ?? 0);
  const half = f.get('halfClock'); // DivConfig::getBool: "true", or a nonzero integer
  const halved = chipType === 2 || (chipType === 1 && (half === 'true' || (parseInt(half ?? '', 10) || 0) !== 0));
  return halved ? master / 2 : master;
}

type NativeChips = { chipIds: number[]; chipFlags?: string[] } | null | undefined;

/** Song index of the AY8910 at dispatch slot `slot` (0 first, 1 the TurboSound second chip), or -1. */
function ayIndex(native: NativeChips, slot: number): number {
  let n = 0;
  return native?.chipIds.findIndex((id) => id === FurnaceDispatchPlatform.AY8910 && n++ === slot) ?? -1;
}

/** Clock of the AY8910 at dispatch slot `slot` (default the first) in a native Furnace song, or undefined when absent. */
export function nativeAyClock(native?: NativeChips, slot = 0): number | undefined {
  const i = ayIndex(native, slot);
  return i < 0 ? undefined : furnaceAyClock(native?.chipFlags?.[i]);
}

/** AY8910 at dispatch slot `slot` (default the first) of a native Furnace song is a YM2149 (ay.cpp setFlags chipType 1). */
export function nativeAyYm2149(native?: NativeChips, slot = 0): boolean {
  const i = ayIndex(native, slot);
  return i >= 0 && Number(parseChipFlags(native?.chipFlags?.[i]).get('chipType') ?? 0) === 1;
}

/**
 * VGM clock and halfClock flag of the first AY8930 in a native Furnace song, or undefined when absent. Mirrors vgmOps.cpp:
 * the header holds the master clock and halfClock goes in the AY flags byte (0x10), not into the clock.
 */
export function nativeAy8930(native?: NativeChips): { clock: number; halfClock: boolean } | undefined {
  const i = native?.chipIds.indexOf(FurnaceDispatchPlatform.AY8930) ?? -1;
  if (i < 0) return undefined;
  const half = parseChipFlags(native?.chipFlags?.[i]).get('halfClock');
  return { clock: furnaceAyClock(native?.chipFlags?.[i], true), halfClock: half === 'true' || (parseInt(half ?? '', 10) || 0) !== 0 };
}

/** ZX Spectrum 128 AY clock: what PT3, PSG/TAYM and the ZX tape player assume. */
export const ZX_AY_CLOCK = 1773400;

/** Clock-dependent AY register groups: [low reg, high reg or -1, max period]. Tone 12-bit, noise 5-bit, envelope 16-bit. */
const AY_PERIODS: ReadonlyArray<readonly [number, number, number]> = [[0, 1, 4095], [2, 3, 4095], [4, 5, 4095], [6, -1, 31], [11, 12, 65535]];

/** Period for a player at dstClock that sounds at the same Hz as `period` at srcClock (rounded, clamped to the register width). */
export function rescaleAyPeriod(period: number, srcClock: number, dstClock: number, max: number): number {
  return Math.min(max, Math.round((period * dstClock) / srcClock));
}

/**
 * AY register writes captured at srcClock, retuned for a player that writes them raw at dstClock: every write to a tone,
 * noise or envelope period register is replaced by both bytes of the rescaled period (from the tracked source state).
 * Writes of other chips and other registers pass through. Port bits above 0x1FF (chip index) keep separate state.
 */
export function rescaleAyWrites<W extends { chipType: number; port: number; data: number }>(writes: readonly W[], srcClock: number, dstClock: number, ayChipType: number): W[] {
  if (!(srcClock > 0) || Math.abs(srcClock - dstClock) < 1e-6) return [...writes];
  const state = new Map<number, Uint8Array>();
  const out: W[] = [];
  for (const w of writes) {
    const reg = w.port & 0x1FF, base = w.port - reg;
    const grp = w.chipType === ayChipType ? AY_PERIODS.find(([lo, hi]) => reg === lo || reg === hi) : undefined;
    if (!grp) { out.push(w); continue; }
    let regs = state.get(base);
    if (!regs) state.set(base, regs = new Uint8Array(16));
    regs[reg] = w.data & 0xFF;
    const [lo, hi, max] = grp;
    const src = hi < 0 ? regs[lo] & 0x1F : regs[lo] | ((hi === 1 || hi === 3 || hi === 5 ? regs[hi] & 0x0F : regs[hi]) << 8);
    const p = rescaleAyPeriod(src, srcClock, dstClock, max);
    out.push({ ...w, port: base + lo, data: p & 0xFF });
    if (hi >= 0) out.push({ ...w, port: base + hi, data: p >> 8 });
  }
  return out;
}

/** Furnace POKEY clockSel (pokey.cpp setFlags): 0 = NTSC 1.79 MHz, anything else = PAL. undefined when the song has no POKEY. */
export function nativePokeyNtsc(native?: { chipIds: number[]; chipFlags?: string[] } | null): boolean | undefined {
  const i = native?.chipIds.indexOf(FurnaceDispatchPlatform.POKEY) ?? -1;
  return i < 0 ? undefined : !Number(parseChipFlags(native?.chipFlags?.[i]).get('clockSel') ?? 0);
}
