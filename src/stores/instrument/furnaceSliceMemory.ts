/**
 * Refuses a Furnace slice kit that does not fit the chip's sample memory. Capacity and use are
 * Furnace's own numbers (DivDispatch::getMemCompo); the bytes a slice takes follow the depth the
 * chip's renderSamples stores a 16-bit user sample at (DivSample::getEndPosition) plus its padding.
 */
import { FurnaceDispatchPlatform as P } from '@engine/furnace-dispatch/platforms';
import { SYNTH_TO_DISPATCH, STAND_INS } from '@engine/furnace-dispatch/synthPlatforms';
import { DIV_INS_ADPCMB, resolveInsType } from '@/lib/export/FurnaceInstrumentEncoder';
import type { FurnaceMemCompo } from '@lib/export/dispatchRegCapture';
import type { FurnaceConfig } from '@/types/instrument/furnace';

interface SliceMemory {
  /** Chip bytes one slice of `frames` 16-bit frames takes. */
  bytes: (frames: number) => number;
  /** Which of the chip's memories (getMemCompo index) the voice's samples go to. */
  index: number;
  /** Top of the sample area when Furnace's compo capacity counts more (SNES: 0xF800, the rest is the IPL area). */
  top?: number;
}

const pcm8 = (n: number) => n;
const pcm16 = (n: number) => n * 2;
const adpcm4 = (n: number) => Math.ceil(n / 2);
const padTo = (block: number, f: (n: number) => number) => (n: number) => Math.ceil(f(n) / block) * block;

/**
 * Chips that render every sample at one depth. Chips that keep each sample's own depth or pick it per
 * sample (C140/C219, MultiPCM, NDS, OPL4, YMZ280B, K053260) have no entry: no check.
 * shortcut: no per-chip bank-boundary rules (YM2610 1 MB banks, NES 4081-byte DPCM cap), add them if a kit trips one.
 */
function sliceMemory(platform: number, insType: number): SliceMemory | undefined {
  switch (platform) {
    case P.AMIGA: case P.SEGAPCM: case P.QSOUND: case P.K007232: case P.X1_010: case P.SOUND_UNIT:
    case P.SUPERVISION: case P.GBA_DMA: case P.GBA_MINMOD:
      return { bytes: pcm8, index: 0 };
    case P.RF5C68: return { bytes: padTo(256, pcm8), index: 0 };
    case P.GA20: return { bytes: padTo(16, pcm8), index: 0 };
    case P.ES5506: return { bytes: pcm16, index: 0 };
    case P.SNES: return { bytes: (n) => 9 * Math.ceil(n / 16), index: 0, top: 0xf800 };
    case P.MSM6295: case P.YM2608: return { bytes: adpcm4, index: 0 };
    case P.NES: return { bytes: (n) => Math.ceil(n / 8), index: 0 };
    case P.YM2610: case P.YM2610B:
      return { bytes: padTo(256, adpcm4), index: insType === DIV_INS_ADPCMB ? 1 : 0 };
    default: return undefined;
  }
}

/** The refusal text when `needed` more bytes do not fit `compo`, else null. */
export function sliceMemoryRefusal(
  chip: string, compo: FurnaceMemCompo, needed: number, sliceCount: number, top = compo.capacity,
): string | null {
  const free = Math.max(0, top - compo.used);
  if (needed <= free) return null;
  return `${sliceCount} slices need ${needed} bytes of ${chip} ${compo.name} sample memory, but only ${free} of ${top} bytes are free. Use fewer or shorter slices.`;
}

/** Bytes the slices take on the chip, or null when the chip has no single render depth (see sliceMemory). */
export function sliceChipBytes(platform: number, insType: number, sliceFrames: readonly number[]): number | null {
  const mem = sliceMemory(platform, insType);
  return mem ? sliceFrames.reduce((sum, n) => sum + mem.bytes(n), 0) : null;
}

/**
 * Refusal for slicing a Furnace voice of `synthType` into slices of `sliceFrames` frames, or null when they
 * fit or the chip reports no memory (not in the song yet, or no single render depth: unchecked).
 */
export async function furnaceSliceMemoryRefusal(
  synthType: string, furnace: FurnaceConfig, sliceFrames: readonly number[],
): Promise<string | null> {
  const platform = SYNTH_TO_DISPATCH[synthType];
  if (platform === undefined) return null;
  const insType = resolveInsType(furnace);
  const mem = sliceMemory(platform, insType);
  if (!mem) return null;
  const { FurnaceDispatchEngine } = await import('@engine/furnace-dispatch/FurnaceDispatchEngine');
  if (!FurnaceDispatchEngine.hasInstance()) return null;
  const engine = FurnaceDispatchEngine.getInstance();
  if (!engine.isInitialized) return null;
  // The song's chip may be the stand-in id (YM2610_EXT for a YM2610 voice).
  for (const p of [platform, ...(STAND_INS[platform] ?? [])]) {
    const compo = await engine.getMemCompo(p, mem.index);
    if (!compo || compo.capacity <= 0) continue;
    const needed = sliceChipBytes(platform, insType, sliceFrames) ?? 0;
    return sliceMemoryRefusal(synthType.replace(/^Furnace/, ''), compo, needed, sliceFrames.length, mem.top ?? compo.capacity);
  }
  return null;
}
