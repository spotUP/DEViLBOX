/**
 * PSG (Bulba AY dump) and TAYM exporters for AY/YM register captures.
 * Frames come from the ZX capture path (captureToFrames): 50 Hz, reg 13 present only on an envelope retrigger.
 *
 * PSG: "PSG" 1A, 12 zero bytes, then per frame: FF (frame start) then (reg,value)*; runs of frame starts with no data
 * between them are FE n (n*4 frames) plus FF for the remainder. FF opens a frame (zxtune INT_BEGIN), it does not close
 * one: real dumps (test-data/psg/uranus.psg) put data straight after FE. No FD end marker (EOF ends the stream).
 * TAYM: see encodeTaym.
 */
import { type RegisterWrite } from './VGMExporter';
import { FurnaceChipType } from '../../engine/chips/FurnaceChipEngine';
import { AY_REG_COUNT, ZX_FRAME_HZ, captureToFrames, type AyFrame } from './zx/zxAyStream';
import { rescaleAyWrites, ZX_AY_CLOCK } from '../furnace/ayClock';

export interface PSGExportOptions {
  title?: string;
  /** AY clock the writes were captured at. PSG is rescaled to the ZX 1.7734 MHz clock; TAYM states it in CHIP.clock_hz. Unknown = written raw. */
  ayClock?: number;
  /** Song chip is a YM2149: TAYM writes CHIP.variant 1 (YM DAC curve). */
  ym2149?: boolean;
  /** TurboSound second AY (dispatch slot 1), from its own Furnace system entry: TAYM's second CHIP record. Unset = the first chip's. */
  ayClock2?: number;
  ym2149Chip2?: boolean;
}

export function canExportPSG(writes: RegisterWrite[]): boolean {
  return writes.some((w) => w.chipType === FurnaceChipType.AY);
}

/** Delta encode; register 13 is written on every retrigger even when the shape is unchanged. */
export function encodePsg(frames: readonly AyFrame[]): Uint8Array {
  const out: number[] = [0x50, 0x53, 0x47, 0x1A, ...new Array<number>(12).fill(0)];
  const cur: Array<number | undefined> = new Array(AY_REG_COUNT).fill(0);
  let empty = 0; // pending frame starts
  const flushEmpty = () => {
    while (empty >= 4) {
      const n = Math.min(255, Math.floor(empty / 4));
      out.push(0xFE, n);
      empty -= n * 4;
    }
    while (empty > 0) { out.push(0xFF); empty--; }
  };
  for (const f of frames) {
    empty++;
    const pairs: number[] = [];
    for (let r = 0; r < AY_REG_COUNT; r++) {
      const v = f[r];
      if (v === undefined || (v === cur[r] && r !== 13)) continue;
      pairs.push(r, v);
      cur[r] = v;
    }
    if (pairs.length === 0) continue;
    flushEmpty();
    out.push(...pairs);
  }
  flushEmpty();
  return Uint8Array.from(out);
}

function chunk(tag: string, payload: Uint8Array): Uint8Array {
  const b = new Uint8Array(8 + payload.length);
  const dv = new DataView(b.buffer);
  for (let i = 0; i < 4; i++) b[i] = tag.charCodeAt(i);
  dv.setUint32(4, payload.length, true);
  b.set(payload, 8);
  return b;
}

/**
 * TAYM draft 0.1 (github.com/ruguevara/taym docs/TAYM-format-draft-0.1.md): TRAK 16-byte record, INFO title,
 * CHIP array of 32-byte records (clock_hz, type 1 = AY, frame_data_tag PSGn), one per stream (TurboSound = two AY
 * records, draft section 6), empty timer pools, PSGn = a standard Bulba .psg with its $FD terminator. Every stream must
 * decode to frameCount frames. clock_hz carries the clock the periods were written for, so no rescale is needed.
 * clockHz / ym2149 may be given per chip; a chip without its own entry takes the first chip's.
 */
export function encodeTaym(psg: Uint8Array | readonly Uint8Array[], frameCount: number, clockHz: number | readonly number[], title = '', ym2149: boolean | readonly boolean[] = false): Uint8Array {
  if (frameCount < 1) throw new Error('TAYM needs at least one frame');
  const clocks = typeof clockHz === 'number' ? [clockHz] : clockHz;
  const yms = typeof ym2149 === 'boolean' ? [ym2149] : ym2149;
  const psgs = psg instanceof Uint8Array ? [psg] : psg;
  const trak = new Uint8Array(16);
  const tv = new DataView(trak.buffer);
  tv.setUint32(0, ZX_FRAME_HZ * 65536, true); // 16.16 Hz
  tv.setUint32(4, frameCount, true);
  tv.setUint32(8, 0xFFFFFFFF, true); // no loop
  trak[12] = psgs.length; // chip_count
  const chip = new Uint8Array(32 * psgs.length);
  const cv = new DataView(chip.buffer);
  psgs.forEach((_, i) => {
    const o = i * 32;
    const ym = yms[i] ?? yms[0] ?? false;
    cv.setUint32(o, Math.round(clocks[i] ?? clocks[0]), true);
    chip[o + 4] = 1; // AY family
    chip[o + 5] = ym ? 1 : 0; // variant: 0 AY, 1 YM2149 (appendix A)
    chip.set([...(ym ? 'YM2149' : 'AY-3-8910')].map((c) => c.charCodeAt(0)), o + 8);
    chip.set([0x50, 0x53, 0x47, 0x30 + i], o + 24); // PSG0, PSG1...
  });
  const info = title ? new TextEncoder().encode(`title=${title}\0\0`) : null;
  const empties = ['TIMR', 'MODS', 'ACTN', 'LANE', 'TLAN', 'VU08', 'VU16', 'VU32'].map((t) => chunk(t, new Uint8Array(0)));
  const streams = psgs.map((p, i) => {
    const psgFd = new Uint8Array(p.length + 1);
    psgFd.set(p); psgFd[p.length] = 0xFD;
    return chunk(`PSG${i}`, psgFd);
  });
  const chunks = [chunk('TRAK', trak), ...(info ? [chunk('INFO', info)] : []), chunk('CHIP', chip), ...empties, ...streams];
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(16 + total);
  const dv = new DataView(out.buffer);
  out.set([0x54, 0x41, 0x59, 0x4D], 0);
  dv.setUint16(4, 1, true);
  dv.setUint16(6, 16, true);
  dv.setUint32(12, total, true);
  let o = 16;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

/** PSG holds one AY: a TurboSound song exports its first chip only (the export panel says so). */
export function exportToPSG(writes: RegisterWrite[], opts: PSGExportOptions = {}): Uint8Array {
  return encodePsg(captureToFrames(opts.ayClock ? rescaleAyWrites(writes, opts.ayClock, ZX_AY_CLOCK, FurnaceChipType.AY) : writes, 44100));
}

/**
 * TAYM keeps the captured periods and states the song clock in CHIP.clock_hz; unknown clock = ZX, as PSG assumes.
 * A TurboSound song (AY writes with chip index 1, port >> 9) gets a second CHIP record and PSG1; both streams are padded
 * to one frame count, as the draft requires. Each CHIP record carries its own chip's clock and YM2149 flag.
 */
export function exportToTAYM(writes: RegisterWrite[], opts: PSGExportOptions = {}): Uint8Array {
  const chips = [captureToFrames(writes, 44100, 0)];
  const second = captureToFrames(writes, 44100, 1);
  if (second.length > 0) chips.push(second);
  const n = Math.max(...chips.map((f) => f.length));
  const psgs = chips.map((f) => encodePsg([...f, ...Array.from({ length: n - f.length }, (): AyFrame => [])]));
  const clock = opts.ayClock ?? ZX_AY_CLOCK, ym = opts.ym2149 ?? false;
  return encodeTaym(psgs.length === 1 ? psgs[0] : psgs, n, [clock, opts.ayClock2 ?? clock], opts.title ?? '', [ym, opts.ym2149Chip2 ?? ym]);
}
