/**
 * The sound chip of the song in the format store, as the Furnace platform that plays the dub deck's
 * generated sounds for it. Null for modern formats, for the C64 (DubBus SID mode has it) and for chips
 * without a dub family yet.
 */
import { getFormatStoreRefOrNull } from '@stores/storeAccess';
import { FurnaceDispatchPlatform as P } from '@/engine/furnace-dispatch/platforms';
import { detectFormat } from '@/lib/import/formatFilenameMatcher';
import { loadedSongFamily } from './loadedSongFamily';

/** Registry keys (formatRegistryData.ts) of the chip formats; the registry itself does not name the chip. */
const PLATFORM_OF_KEY: Readonly<Record<string, number>> = {
  adplug: P.OPL3,
  nsf: P.NES, ned: P.NES, famitracker: P.NES,
  gbs: P.GB,
  ym: P.AY8910, sndh: P.AY8910, ay: P.AY8910, ayStructured: P.AY8910, pt3: P.AY8910, zxtune: P.AY8910,
};

/** Furnace song chips that are the same chip, or a close relation of it. */
const PLATFORM_OF_CHIP: ReadonlyMap<number, number> = new Map([
  [P.AMIGA, P.AMIGA], [P.GB, P.GB],
  [P.NES, P.NES], [P.NES_VRC7, P.NES], [P.NES_FDS, P.NES], [P.MMC5, P.NES],
  [P.AY8910, P.AY8910], [P.AY8930, P.AY8910],
  ...[P.OPL, P.OPL2, P.OPL3, P.OPL_DRUMS, P.OPL2_DRUMS, P.OPL3_DRUMS, P.OPL4, P.OPL4_DRUMS, P.ESFM]
    .map((p): [number, number] => [p, P.OPL3]),
]);

export function loadedSongChip(): number | null {
  const format = (getFormatStoreRefOrNull()?.getState() ?? {}) as {
    sourceFileName?: string | null;
    furnaceNative?: { chipIds?: readonly number[] } | null;
  };
  const chips = format.furnaceNative?.chipIds;
  if (chips?.length) {
    const known = chips.find((id) => PLATFORM_OF_CHIP.has(id));
    return known === undefined ? null : PLATFORM_OF_CHIP.get(known) ?? null;
  }
  const key = format.sourceFileName ? detectFormat(format.sourceFileName)?.key : undefined;
  return (key ? PLATFORM_OF_KEY[key] : undefined) ?? (loadedSongFamily() === 'amiga' ? P.AMIGA : null);
}
