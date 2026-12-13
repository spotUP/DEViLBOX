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
 * CHIP 32-byte record (clock_hz, type 1 = AY, frame_data_tag PSG0), empty timer pools, PSG0 = a standard Bulba
 * .psg with its $FD terminator. clock_hz carries the clock the periods were written for, so no rescale is needed.
 */
export function encodeTaym(psg: Uint8Array, frameCount: number, clockHz: number, title = '', ym2149 = false): Uint8Array {
  if (frameCount < 1) throw new Error('TAYM needs at least one frame');
  const trak = new Uint8Array(16);
  const tv = new DataView(trak.buffer);
  tv.setUint32(0, ZX_FRAME_HZ * 65536, true); // 16.16 Hz
  tv.setUint32(4, frameCount, true);
  tv.setUint32(8, 0xFFFFFFFF, true); // no loop
  trak[12] = 1; // chip_count
  const chip = new Uint8Array(32);
  const cv = new DataView(chip.buffer);
  cv.setUint32(0, Math.round(clockHz), true);
  chip[4] = 1; // AY family
  chip[5] = ym2149 ? 1 : 0; // variant: 0 AY, 1 YM2149 (appendix A)
  chip.set([...(ym2149 ? 'YM2149' : 'AY-3-8910')].map((c) => c.charCodeAt(0)), 8);
  chip.set([0x50, 0x53, 0x47, 0x30], 24); // PSG0
  const info = title ? new TextEncoder().encode(`title=${title}\0\0`) : null;
  const empties = ['TIMR', 'MODS', 'ACTN', 'LANE', 'TLAN', 'VU08', 'VU16', 'VU32'].map((t) => chunk(t, new Uint8Array(0)));
  const psgFd = new Uint8Array(psg.length + 1);
  psgFd.set(psg); psgFd[psg.length] = 0xFD;
  const chunks = [chunk('TRAK', trak), ...(info ? [chunk('INFO', info)] : []), chunk('CHIP', chip), ...empties, chunk('PSG0', psgFd)];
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

export function exportToPSG(writes: RegisterWrite[], opts: PSGExportOptions = {}): Uint8Array {
  return encodePsg(captureToFrames(opts.ayClock ? rescaleAyWrites(writes, opts.ayClock, ZX_AY_CLOCK, FurnaceChipType.AY) : writes, 44100));
}

/** TAYM keeps the captured periods and states the song clock in CHIP.clock_hz; unknown clock = ZX, as PSG assumes. */
export function exportToTAYM(writes: RegisterWrite[], opts: PSGExportOptions = {}): Uint8Array {
  const frames = captureToFrames(writes, 44100);
  return encodeTaym(encodePsg(frames), frames.length, opts.ayClock ?? ZX_AY_CLOCK, opts.title ?? '', opts.ym2149);
}
