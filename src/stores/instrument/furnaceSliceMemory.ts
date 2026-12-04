/**
 * Refuses a Furnace slice kit that does not fit the chip's sample memory. Capacity and use are
 * Furnace's own numbers (DivDispatch::getMemCompo); the slices are laid out from where the chip's
 * renderSamples stopped, with its depth, padding, bank and end-of-memory rules (platform/<chip>.cpp),
 * and refused when one would not load whole.
 */
import { FurnaceDispatchPlatform as P } from '@engine/furnace-dispatch/platforms';
import { SYNTH_TO_DISPATCH, STAND_INS } from '@engine/furnace-dispatch/synthPlatforms';
import { DIV_INS_ADPCMB, resolveInsType } from '@/lib/export/FurnaceInstrumentEncoder';
import type { FurnaceMemCompo } from '@lib/export/dispatchRegCapture';
import type { FurnaceConfig } from '@/types/instrument/furnace';

/** One slice placed at memPos `pos`: where renderSamples continues, and whether the slice loads whole. */
interface Step { next: number; ok: boolean }

interface SliceMemory {
  /** Bytes compo.used counts past renderSamples' last memPos (an end marker). */
  tail?: number;
  /** Memory bytes the kit adds in front of the samples (SNES sample directory). */
  reserve?: (count: number) => number;
  /** Top of the sample area when the compo capacity counts more (SNES IPL area, Sound Unit echo). */
  top?: (compo: FurnaceMemCompo) => number;
  /** The most samples the chip loads (MSM6295 phrase table). */
  maxSamples?: number;
  /** The longest sample the chip plays whole: bytes one slice of n frames takes, and the most it may take. */
  sampleCap?: { bytes: (frames: number) => number; cap: number };
  step: (pos: number, frames: number, cap: number) => Step;
}

const DIV_MEMORY_SAMPLE = 3;
const DIV_MEMORY_ECHO = 9;
const alignUp = (x: number, a: number) => Math.ceil(x / a) * a;
const crosses = (pos: number, len: number, bank: number) => Math.floor(pos / bank) !== Math.floor((pos + len) / bank);
const toBank = (pos: number, len: number, bank: number) => (crosses(pos, len, bank) ? alignUp(pos, bank) : pos);
/** DivSample 4-bit ADPCM length (lengthA/lengthB): (n+1)/2 bytes padded to 256. */
const adpcm256 = (n: number) => alignUp(Math.ceil(n / 2), 256);
/** Furnace's `memPos+len>=capacity` test: the slice must end below the top. */
const below = (pos: number, len: number, cap: number): Step => ({ next: pos + len, ok: pos + len < cap });
/** Only the per-sample cap is checked; the memory layout is not followed (see the shortcut below). */
const capOnly = (bytes: (frames: number) => number, cap: number): SliceMemory =>
  ({ sampleCap: { bytes, cap }, step: (pos) => ({ next: pos, ok: true }) });

/**
 * Chips with one render depth and a layout we follow byte for byte. No entry, no check: NDS, YMZ280B.
 * sampleCap: the longest slice renderSamples loads (or the chip plays) whole, in bytes after encoding.
 * Slices are always 16-bit PCM (placeUserSample, opnbVoices.ts, places them at depth 16), so chips that keep
 * each sample's own depth get the cap of that depth: QSound/K053260/MultiPCM render it as 8-bit, OPL4 as 16-bit.
 * shortcut: QSound, C140/C219, MultiPCM, OPL4, K053260 and banked MSM6295 memory is unchecked (QSound PCM and
 * ADPCM share one ROM and compo.used counts only the ADPCM end; C140/C219 lay samples out in four 128 KB bank
 * entries; banked MSM6295 packs 32 phrases per bank), only their per-sample cap is; add the layout if a kit trips one.
 */
function sliceMemory(platform: number, insType: number, compo: FurnaceMemCompo): SliceMemory | undefined {
  switch (platform) {
    case P.AMIGA: // Chip RAM, each sample aligned to a word.
      return { step: (pos, n, cap) => ({ next: alignUp(pos + n, 2), ok: pos + n <= cap }) };
    case P.SEGAPCM: // 64 KB banks, each sample placed to end on a 256-byte page.
      // renderSamples clamps alignedSize to 65279 bytes (segapcm.cpp).
      return { sampleCap: { bytes: (n) => n, cap: 65279 }, step: (pos, n, cap) => {
        const len = Math.min(n, 65279);
        let at = toBank(pos, len, 0x10000);
        if (len & 0xff) at = alignUp(at, 256) + 256 - (len & 0xff);
        return { next: at + len, ok: at < cap && at + len <= cap };
      } };
    case P.K007232: // 128 KB banks, one end byte; Furnace counts the length twice in its loaded test.
      // renderSamples clamps actualLength to 131072-2 bytes (k007232.cpp).
      return { sampleCap: { bytes: (n) => n, cap: 131070 }, step: (pos, n, cap) => {
        const len = Math.min(n, 131070);
        const next = toBank(pos, len + 1, 0x20000) + len + 1;
        return { next, ok: len <= cap - pos - 2 && next + len < cap - 1 };
      } };
    case P.X1_010: // 4 KB pages; banked (16 MB) also 128 KB banks.
      // Banked: renderSamples clamps paddedLen to 131072 bytes (x1_010.cpp).
      return { tail: 256, sampleCap: compo.capacity > 1048576 ? { bytes: (n) => n, cap: 131072 } : undefined, step: (pos, n, cap) => {
        const banked = cap > 1048576;
        const len = banked ? Math.min(alignUp(n, 4096), 131072) : alignUp(n, 4096);
        return below(banked ? toBank(pos, len, 0x20000) : pos, len, cap);
      } };
    case P.SOUND_UNIT:
      return { step: (pos, n, cap) => below(pos, n, cap),
        top: (c) => Math.min(c.capacity, ...c.entries.filter((e) => e.type === DIV_MEMORY_ECHO).map((e) => e.begin)) };
    case P.SUPERVISION: // 4-bit, 32-byte pages, 4 KB max, 16 KB banks.
      // tick writes the DMA length as MIN(len>>4,255) 16-byte units (supervision.cpp): 4080 bytes at most.
      return { sampleCap: { bytes: (n) => Math.floor(n / 2), cap: 4080 }, step: (pos, n, cap) => {
        const len = Math.min(alignUp(Math.floor(n / 2), 32), 4096);
        return below(toBank(pos, len, 0x4000), len, cap);
      } };
    case P.GBA_DMA:
      return { step: (pos, n, cap) => ({ next: alignUp(pos + n, 16), ok: pos + n <= cap }) };
    case P.GBA_MINMOD: // 16 bytes of one-shot tail after each sample.
      return { step: (pos, n, cap) => ({ next: pos + n + Math.min(Math.max(cap - pos - n, 0), 16), ok: pos + n <= cap }) };
    case P.RF5C68: // 32-byte loop-end block, then a 256-byte page.
      return { step: (pos, n, cap) => ({ next: alignUp(pos + n + 32, 256), ok: pos + n + 32 <= cap }) };
    case P.GA20: // One end byte, 16-byte align; Furnace counts the length twice in its loaded test.
      return { step: (pos, n, cap) => {
        const end = pos + n + 1;
        return { next: alignUp(end, 16), ok: n <= cap - pos - 1 && end + n < cap - 1 };
      } };
    case P.ES5506: // 16-bit, 4 MB banks with 128 silent bytes at each bank start and the top.
      // renderSamples clamps length16 to 4194304-128 bytes (es5506.cpp).
      return { tail: 256, sampleCap: { bytes: (n) => n * 2, cap: 4194304 - 128 }, step: (pos, n, cap) => {
        const len = Math.min(n * 2, 4194304 - 128);
        const at = crosses(pos, len + 128, 0x400000) ? alignUp(pos, 0x400000) + 128 : pos;
        return below(at, len, cap - 128);
      } };
    case P.SNES: // BRR 9 bytes per 16 frames; each sample adds a 4-byte directory entry. used counts the echo.
      return { top: () => 0xf800, reserve: (count) => 4 * count,
        step: (pos, n, cap) => ({ next: pos + 9 * Math.ceil(n / 16), ok: pos + 9 * Math.ceil(n / 16) <= cap }) };
    case P.MSM6295:
      // Banked: renderSamples clamps paddedLen to 65536-0x400 bytes, and plays that length (msm6295.cpp).
      if (compo.capacity > 262144) return capOnly((n) => Math.ceil(n / 2), 65536 - 0x400);
      return { tail: 256, maxSamples: 128, step: (pos, n, cap) => below(pos, Math.ceil(n / 2), cap) };
    case P.YM2608: // ADPCM-B, 256 KB banks; renderSamples clamps paddedLen to 262144 bytes (ym2608.cpp).
      return { tail: 256, sampleCap: { bytes: adpcm256, cap: 262144 }, step: (pos, n, cap) => {
        const len = Math.min(adpcm256(n), 262144);
        return below(toBank(pos, len, 0x40000), len, cap);
      } };
    case P.NES: // DPCM 1 bit, 64-byte pages, 16 KB banks; Furnace places a >4081-byte sample as 4096.
      // $4013 holds (len-1)/16, clamped to 255 (nes.cpp tick): a sample over 255*16+1 bytes plays cut short.
      return { sampleCap: { bytes: (n) => 1 + alignUp(Math.floor((n - 1) / 8), 16), cap: 4081 }, step: (pos, n, cap) => {
        const padded = alignUp(1 + alignUp(Math.floor((n - 1) / 8), 16), 64);
        return below(toBank(pos, padded, 0x4000), padded > 4081 ? 4096 : padded, cap);
      } };
    case P.YM2610: case P.YM2610B:
      if (insType === DIV_INS_ADPCMB) return { tail: 256, step: (pos, n, cap) => below(pos, adpcm256(n), cap) };
      // ADPCM-A: 1 MB banks; renderSamples clamps paddedLen to 1048576 bytes (ym2610shared.h).
      return { tail: 256, sampleCap: { bytes: adpcm256, cap: 1048576 }, step: (pos, n, cap) => {
        const len = Math.min(adpcm256(n), 1048576);
        return below(toBank(pos, len, 0x100000), len, cap);
      } };
    // renderSamples clamps length16+4 (C140) / length8+4 (C219) to 131072 bytes (c140.cpp).
    case P.C140: return capOnly((n) => n * 2, 131072 - 4);
    case P.C219: return capOnly((n) => n, 131072 - 4);
    // PCM channels: renderSamples clamps length8 to 65536-16 bytes (qsound.cpp:827), key-on too (:327). The ADPCM
    // copy of the same sample (3 ADPCM channels) holds twice as many frames; the PCM cap is the one that cuts first.
    case P.QSOUND: return capOnly((n) => n, 65536 - 16);
    // A 16-bit sample takes the 8-bit path: MIN(65535, end position) bytes (k053260.cpp:534).
    case P.K053260: return capOnly((n) => n, 65535);
    // A 16-bit sample takes the default (8-bit) path: MIN(65535, frames+1) bytes (multipcm.cpp:734-735).
    case P.MULTIPCM: return capOnly((n) => n + 1, 65535);
    // 16-bit: MIN(131070, bytes+2) (opl.cpp:3724-3725); the header end address (frames+1 up to 0x10000) allows more.
    case P.OPL4: return capOnly((n) => n * 2 + 2, 131070);
    default: return undefined;
  }
}

export interface SliceFit {
  ok: boolean; needed: number; free: number; top: number; tooMany?: boolean;
  /** First slice (1-based) longer than the chip plays whole. */
  tooLong?: { slice: number; bytes: number; cap: number };
}

/** Lays `sliceFrames` out after what is in `compo` the way the chip's renderSamples does; null when unchecked. */
export function sliceKitFit(
  platform: number, insType: number, compo: FurnaceMemCompo, sliceFrames: readonly number[],
): SliceFit | null {
  const mem = sliceMemory(platform, insType, compo);
  if (!mem) return null;
  const top = mem.top?.(compo) ?? compo.capacity;
  const start = compo.used - (mem.tail ?? 0);
  let pos = start + (mem.reserve?.(sliceFrames.length) ?? 0);
  let ok = true;
  for (const n of sliceFrames) {
    const s = mem.step(pos, n, top);
    ok &&= s.ok;
    pos = s.next;
  }
  // New samples go after the song's last one, so this index is the lowest a slice can get.
  const lastAsset = Math.max(-1, ...compo.entries.filter((e) => e.type === DIV_MEMORY_SAMPLE).map((e) => e.asset));
  const tooMany = mem.maxSamples !== undefined && lastAsset + 1 + sliceFrames.length > mem.maxSamples;
  const cap = mem.sampleCap;
  const longIdx = cap ? sliceFrames.findIndex((n) => cap.bytes(n) > cap.cap) : -1;
  const tooLong = cap && longIdx >= 0 ? { slice: longIdx + 1, bytes: cap.bytes(sliceFrames[longIdx]), cap: cap.cap } : undefined;
  return { ok: ok && !tooMany && !tooLong, needed: pos - start, free: Math.max(0, top - start), top, tooMany, tooLong };
}

/** The refusal text for a kit that does not fit, else null. */
export function sliceMemoryRefusal(chip: string, compoName: string, fit: SliceFit, sliceCount: number): string | null {
  if (fit.ok) return null;
  if (fit.tooLong) {
    const { slice, bytes, cap } = fit.tooLong;
    return `Slice ${slice} needs ${bytes} bytes, but ${chip} plays at most ${cap} bytes per sample. Use more or shorter slices.`;
  }
  if (fit.tooMany) return `${sliceCount} slices are more samples than ${chip} can hold. Use fewer slices.`;
  return `${sliceCount} slices need ${fit.needed} bytes of ${chip} ${compoName} sample memory, but only ${fit.free} of ${fit.top} bytes are free. Use fewer or shorter slices.`;
}

/**
 * Refusal for slicing a Furnace voice of `synthType` into slices of `sliceFrames` frames, or null when they
 * fit or there is nothing to check against: chip not in the song, engine not started, worklet silent
 * (getMemCompo null after 1 s), or a chip without a followed layout (see sliceMemory).
 */
export async function furnaceSliceMemoryRefusal(
  synthType: string, furnace: FurnaceConfig, sliceFrames: readonly number[],
): Promise<string | null> {
  const platform = SYNTH_TO_DISPATCH[synthType];
  if (platform === undefined) return null;
  const insType = resolveInsType(furnace);
  // getMemCompo index: YM2610 0 ADPCM-A, 1 ADPCM-B.
  const index = (platform === P.YM2610 || platform === P.YM2610B) && insType === DIV_INS_ADPCMB ? 1 : 0;
  const { FurnaceDispatchEngine } = await import('@engine/furnace-dispatch/FurnaceDispatchEngine');
  if (!FurnaceDispatchEngine.hasInstance()) return null;
  const engine = FurnaceDispatchEngine.getInstance();
  if (!engine.isInitialized) return null;
  // The song's chip may be the stand-in id (YM2610_EXT for a YM2610 voice).
  for (const p of [platform, ...(STAND_INS[platform] ?? [])]) {
    const compo = await engine.getMemCompo(p, index);
    if (!compo || compo.capacity <= 0) continue;
    const fit = sliceKitFit(platform, insType, compo, sliceFrames);
    return fit && sliceMemoryRefusal(synthType.replace(/^Furnace/, ''), compo.name, fit, sliceFrames.length);
  }
  return null;
}
