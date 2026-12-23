/**
 * The sound chip of the song in the format store, as the Furnace platform that plays the dub deck's
 * generated sounds for it. `C64_6581` stands for the SID sounds (SIDDubSynths). Null for modern formats, for
 * SID files (DubBus SID mode has them) and for chips without a dub family.
 */
import { getFormatStoreRefOrNull, getInstrumentStoreRef } from '@stores/storeAccess';
import { FurnaceDispatchPlatform as P } from '@/engine/furnace-dispatch/platforms';
import { detectFormat } from '@/lib/import/formatFilenameMatcher';
import { vgmChips } from '@/lib/import/formats/GameMusicParser';
import { loadedSongFamily } from './loadedSongFamily';

/** Registry keys (formatRegistryData.ts) of the chip formats; the registry itself does not name the chip. */
const PLATFORM_OF_KEY: Readonly<Record<string, number>> = {
  adplug: P.OPL3,
  nsf: P.NES, ned: P.NES, famitracker: P.NES,
  gbs: P.GB,
  ym: P.AY8910, sndh: P.AY8910, ay: P.AY8910, ayStructured: P.AY8910, pt3: P.AY8910, zxtune: P.AY8910,
  gym: P.YM2612, spc: P.SNES, hes: P.PCE, sap: P.POKEY, 'asap-native': P.POKEY, mdx: P.YM2151,
  // PC-88/PC-98: the YM2203, or the YM2608 that contains one. TFM Music Maker drives two YM2203.
  pmd: P.YM2203, fmp: P.YM2203, s98: P.YM2203, tfmMusicMaker: P.YM2203,
};

/** The chips of a VGM. Several in one file: the first of this list, so FM (the melody) goes before the PSG. */
const VGM_CHIP_ORDER: ReadonlyArray<[string, number]> = [['YM2612', P.YM2612], ['YM2413', P.OPLL], ['SN76489', P.SMS]];

/** A VGM of other chips is rebuilt by VGMParser: one instrument per chip of the header, FM first. */
const PLATFORM_OF_VGM_SYNTH: Readonly<Record<string, number>> = {
  FurnaceOPN: P.YM2612, FurnaceOPM: P.YM2151, FurnaceOPN2203: P.YM2203, FurnaceOPNA: P.YM2203, FurnaceOPNB: P.YM2203,
  FurnaceOPL: P.OPL3, FurnaceOPLL: P.OPLL, FurnacePSG: P.SMS, FurnaceAY: P.AY8910,
};

/** Furnace song chips that are the same chip, or a close relation of it. */
const PLATFORM_OF_CHIP: ReadonlyMap<number, number> = new Map([
  [P.AMIGA, P.AMIGA], [P.GB, P.GB],
  [P.NES, P.NES], [P.NES_VRC7, P.NES], [P.NES_FDS, P.NES], [P.MMC5, P.NES],
  [P.AY8910, P.AY8910], [P.AY8930, P.AY8910],
  ...[P.OPL, P.OPL2, P.OPL3, P.OPL_DRUMS, P.OPL2_DRUMS, P.OPL3_DRUMS, P.OPL4, P.OPL4_DRUMS, P.ESFM]
    .map((p): [number, number] => [p, P.OPL3]),
  [P.SMS, P.SMS], [P.T6W28, P.SMS],
  ...[P.GENESIS, P.GENESIS_EXT, P.YM2612, P.YM2612_EXT, P.YM2612_DUALPCM, P.YM2612_DUALPCM_EXT, P.YM2612_CSM]
    .map((p): [number, number] => [p, P.YM2612]),
  [P.SNES, P.SNES], [P.PCE, P.PCE], [P.POKEY, P.POKEY], [P.SCC, P.SCC], [P.SCC_PLUS, P.SCC], [P.MSX2, P.SCC],
  ...[P.OPLL, P.OPLL_DRUMS, P.VRC7, P.SMS_OPLL].map((p): [number, number] => [p, P.OPLL]),
  ...[P.YM2203, P.YM2203_EXT, P.YM2203_CSM, P.YM2608, P.YM2608_EXT, P.YM2608_CSM, P.YM2610_CRAP, P.YM2610_CRAP_EXT,
    P.YM2610_FULL, P.YM2610_FULL_EXT, P.YM2610_CSM, P.YM2610B, P.YM2610B_EXT, P.YM2610B_CSM]
    .map((p): [number, number] => [p, P.YM2203]),
  [P.YM2151, P.YM2151], [P.ARCADE, P.YM2151],
  [P.C64_6581, P.C64_6581], [P.C64_8580, P.C64_6581], [P.C64_PCM, P.C64_6581],
]);

function vgmPlatform(file: ArrayBuffer | null | undefined): number | null {
  if (file) {
    const names = vgmChips(file);
    // Before version 1.10 one clock stands for both FM chips: the YM2413 runs at 3.58 MHz, the YM2612 at 7.67.
    if (names.startsWith('FM')) return (new DataView(file).getUint32(0x10, true) & 0x3fffffff) > 5_000_000 ? P.YM2612 : P.OPLL;
    return VGM_CHIP_ORDER.find(([name]) => names.includes(name))?.[1] ?? null;
  }
  const { instruments } = getInstrumentStoreRef().getState() as { instruments?: ReadonlyArray<{ synthType?: string }> };
  return PLATFORM_OF_VGM_SYNTH[instruments?.[0]?.synthType ?? ''] ?? null;
}

/** KSS header byte 0x0F: bit 0 the YM2413 (FM-PAC), bit 1 the SN76489; otherwise MSX with the SCC. */
function kssPlatform(file: ArrayBuffer | null | undefined): number {
  const flags = file && file.byteLength > 0x0f ? new Uint8Array(file)[0x0f] : 0;
  return flags & 1 ? P.OPLL : flags & 2 ? P.SMS : P.SCC;
}

export function loadedSongChip(): number | null {
  const format = (getFormatStoreRefOrNull()?.getState() ?? {}) as {
    sourceFileName?: string | null;
    furnaceNative?: { chipIds?: readonly number[] } | null;
    gmeFileData?: ArrayBuffer | null;
  };
  const chips = format.furnaceNative?.chipIds;
  if (chips?.length) {
    const known = chips.find((id) => PLATFORM_OF_CHIP.has(id));
    return known === undefined ? null : PLATFORM_OF_CHIP.get(known) ?? null;
  }
  const key = format.sourceFileName ? detectFormat(format.sourceFileName)?.key : undefined;
  if (key === 'vgm') return vgmPlatform(format.gmeFileData);
  if (key === 'kss') return kssPlatform(format.gmeFileData);
  return (key ? PLATFORM_OF_KEY[key] : undefined) ?? (loadedSongFamily() === 'amiga' ? P.AMIGA : null);
}
