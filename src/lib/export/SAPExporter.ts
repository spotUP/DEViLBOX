/**
 * SAP (Slight Atari Player) Exporter
 * Atari 8-bit POKEY music format
 *
 * SAP types ASAP plays: B (6502 INIT + PLAYER routine), C (CMC), D (digi), S (softsynth).
 * There is no "TYPE R" in ASAP: a file saying so is refused at load.
 *
 * We export TYPE B: a 76-byte 6502 player plus a change-only POKEY register stream.
 * Stream, one entry per player call: count n, then n (register, value) pairs, register $00-$08
 * for $D200-$D208 and $10-$18 for the second POKEY at $D210. Count $FF jumps to the loop frame,
 * which (like frame 0) carries every register so the loop starts from a known state.
 */

import { FurnaceChipType } from '../../engine/chips/FurnaceChipEngine';
import type { RegisterWrite } from './VGMExporter';
import { parseRegisterLog } from './VGMExporter';

// POKEY Register addresses (relative to $D200) - exported for documentation
export const POKEY_REG = {
  AUDF1: 0x00,  // Audio frequency 1
  AUDC1: 0x01,  // Audio control 1
  AUDF2: 0x02,  // Audio frequency 2
  AUDC2: 0x03,  // Audio control 2
  AUDF3: 0x04,  // Audio frequency 3
  AUDC3: 0x05,  // Audio control 3
  AUDF4: 0x06,  // Audio frequency 4
  AUDC4: 0x07,  // Audio control 4
  AUDCTL: 0x08, // Audio control (global)
  STIMER: 0x09, // Start timers
  SKREST: 0x0A, // Reset serial status
  POTGO: 0x0B,  // Start pot scan
  // 0x0C-0x0D unused
  SEROUT: 0x0D, // Serial output
  IRQEN: 0x0E,  // IRQ enable
  SKCTLS: 0x0F, // Serial control
} as const;

// Standard POKEY clock rates - exported for documentation
export const POKEY_CLOCKS = {
  NTSC: 1789773,  // NTSC (North America)
  PAL: 1773447,   // PAL (Europe)
} as const;

export interface SAPExportOptions {
  author?: string;
  name?: string;
  date?: string;
  songs?: number;       // Number of subsongs (default: 1)
  defaultSong?: number; // Default subsong to play
  stereo?: boolean;     // Dual POKEY (stereo)
  ntsc?: boolean;       // NTSC timing (default: PAL)
  fastplay?: number;    // Lines per frame (default: 312 PAL, 262 NTSC)
  loopPoint?: number;   // Frame number for loop
  tickHz?: number;      // Song tick rate (Furnace subsong hz): one data frame per tick, FASTPLAY set to match
}

/**
 * Data frame rate and FASTPLAY line count. Without tickHz: one frame per video frame (50/60), no FASTPLAY.
 * With tickHz: frames at the song's tick rate, FASTPLAY = scanlines per tick (POKEY clock / 114 per line),
 * repeating each tick k times when one tick is longer than the 312 lines a SAP player call may span.
 */
function sapTiming(options: SAPExportOptions): { fps: number; fastplay?: number } {
  const ntsc = !!options.ntsc;
  const hz = options.tickHz;
  if (!hz || hz <= 0) return { fps: ntsc ? 60 : 50, fastplay: options.fastplay };
  const lineRate = (ntsc ? POKEY_CLOCKS.NTSC : POKEY_CLOCKS.PAL) / 114;
  const fps = hz * Math.ceil(lineRate / hz / 312);
  const lines = Math.round(lineRate / fps);
  return { fps, fastplay: options.fastplay ?? (lines === (ntsc ? 262 : 312) ? undefined : lines) };
}

/**
 * Build SAP text header
 */
function hex4(n: number): string {
  return n.toString(16).toUpperCase().padStart(4, '0');
}

// 6502 player, assembled at $1000. Zero page: $F0/$F1 stream pointer, $F2 register scratch.
const SAP_CODE_ORG = 0x1000;
const SAP_INIT = 0x1000;
const SAP_PLAYER = 0x1011;
const SAP_GET = 0x1037;
const SAP_DATA_ORG = 0x1100;
const SAP_IO_START = 0xd000; // $D000-$D7FF is hardware: the stream skips it
const SAP_IO_END = 0xd800;
const SAP_DATA_END = 0xfffa; // keep the 6502 vectors free

function sapPlayerCode(data: number, loop: number): Uint8Array {
  const lo = (a: number) => a & 0xff;
  const hi = (a: number) => a >> 8;
  return new Uint8Array([
    // INIT $1000: ptr = data; SKCTL = 3 on both POKEYs (sound on)
    0xa9, lo(data), 0x85, 0xf0, 0xa9, hi(data), 0x85, 0xf1,
    0xa9, 0x03, 0x8d, 0x0f, 0xd2, 0x8d, 0x1f, 0xd2, 0x60,
    // PLAYER $1011: n = get; if n == $FF { ptr = loop; n = get }
    0x20, lo(SAP_GET), hi(SAP_GET), 0xc9, 0xff, 0xd0, 0x0b,
    0xa9, lo(loop), 0x85, 0xf0, 0xa9, hi(loop), 0x85, 0xf1, 0x20, lo(SAP_GET), hi(SAP_GET),
    // $1023: X = n; while X-- { reg = get; POKEY[reg] = get }
    0xaa, 0xf0, 0x10,
    0x20, lo(SAP_GET), hi(SAP_GET), 0x85, 0xf2, 0x20, lo(SAP_GET), hi(SAP_GET),
    0xa4, 0xf2, 0x99, 0x00, 0xd2, 0xca, 0xd0, 0xf0, 0x60,
    // get $1037: A = (ptr); ptr++, skipping $D000-$D7FF
    0xa0, 0x00, 0xb1, 0xf0, 0xe6, 0xf0, 0xd0, 0x0c, 0xe6, 0xf1,
    0xa4, 0xf1, 0xc0, hi(SAP_IO_START), 0xd0, 0x04, 0xa0, hi(SAP_IO_END), 0x84, 0xf1, 0x60,
  ]);
}

/** 6502 address of stream byte `offset` (the stream skips the I/O hole). */
function sapStreamAddr(offset: number): number {
  const a = SAP_DATA_ORG + offset;
  return a < SAP_IO_START ? a : a + (SAP_IO_END - SAP_IO_START);
}

/** Atari binary block: start, end (inclusive), bytes. */
function binaryBlock(start: number, bytes: Uint8Array): Uint8Array {
  const end = start + bytes.length - 1;
  const out = new Uint8Array(4 + bytes.length);
  out.set([start & 0xff, start >> 8, end & 0xff, end >> 8]);
  out.set(bytes, 4);
  return out;
}

/** Change-only register stream from per-frame register snapshots (see file header). */
function buildRegisterStream(frames: Uint8Array, bytesPerFrame: number, loopFrame: number): { stream: Uint8Array; loopOffset: number } {
  const out: number[] = [];
  const prev = new Uint8Array(bytesPerFrame);
  let loopOffset = 0;
  const frameCount = frames.length / bytesPerFrame;
  for (let f = 0; f < frameCount; f++) {
    if (f === loopFrame) loopOffset = out.length;
    const full = f === 0 || f === loopFrame;
    const pairs: number[] = [];
    for (let i = 0; i < bytesPerFrame; i++) {
      const v = frames[f * bytesPerFrame + i];
      if (full || v !== prev[i]) pairs.push(i < 9 ? i : 0x10 + i - 9, v);
      prev[i] = v;
    }
    out.push(pairs.length / 2, ...pairs);
  }
  out.push(0xff);
  return { stream: new Uint8Array(out), loopOffset };
}

function buildSAPHeader(
  options: SAPExportOptions,
  frameCount: number
): string {
  const lines: string[] = ['SAP'];

  // Required fields
  lines.push(`AUTHOR "${options.author || 'DEViLBOX'}"`);
  lines.push(`NAME "${options.name || 'Untitled'}"`);
  lines.push(`DATE "${options.date || new Date().getFullYear()}"`);

  lines.push('TYPE B');
  lines.push(`INIT ${hex4(SAP_INIT)}`);
  lines.push(`PLAYER ${hex4(SAP_PLAYER)}`);

  // Timing
  if (options.ntsc) {
    lines.push('NTSC');
  }

  // Stereo (dual POKEY)
  if (options.stereo) {
    lines.push('STEREO');
  }

  // Fastplay (scanlines per player call)
  const { fps, fastplay } = sapTiming(options);
  if (fastplay) {
    lines.push(`FASTPLAY ${fastplay}`);
  }

  // Number of subsongs
  if (options.songs && options.songs > 1) {
    lines.push(`SONGS ${options.songs}`);
    if (options.defaultSong) {
      lines.push(`DEFSONG ${options.defaultSong}`);
    }
  }

  // Duration in frames (for players that support it)
  lines.push(`TIME ${formatTime(frameCount, fps)}`);

  // Empty line before binary data
  lines.push('');

  return lines.join('\r\n');
}

/**
 * Format time as MM:SS.mmm
 */
function formatTime(frames: number, fps: number): string {
  const totalSeconds = frames / fps;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.floor(totalSeconds % 60);
  const ms = Math.floor((totalSeconds % 1) * 1000);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

/**
 * Group writes by frame
 */
function groupWritesByFrame(
  writes: RegisterWrite[],
  samplesPerFrame: number
): Map<number, RegisterWrite[]> {
  const frames = new Map<number, RegisterWrite[]>();

  for (const write of writes) {
    const frame = Math.floor(write.timestamp / samplesPerFrame);
    if (!frames.has(frame)) {
      frames.set(frame, []);
    }
    frames.get(frame)!.push(write);
  }

  return frames;
}

/**
 * Per-frame POKEY register snapshots
 * Each frame is 9 bytes (AUDF1-4, AUDC1-4, AUDCTL)
 * For stereo, 18 bytes per frame
 */
function buildRawPOKEYData(
  writes: RegisterWrite[],
  options: SAPExportOptions
): { data: Uint8Array; frameCount: number } {
  const samplesPerFrame = 44100 / sapTiming(options).fps;

  // POKEY writes only: TIA or any other chip's registers poured into POKEY registers are garbage
  const allWrites = writes.filter(w => w.chipType === FurnaceChipType.POKEY);

  // Group by frame
  const frameGroups = groupWritesByFrame(allWrites, samplesPerFrame);

  // Find max frame
  const maxFrame = Math.max(...frameGroups.keys(), 0);
  const frameCount = maxFrame + 1;

  // Bytes per frame: 9 for mono, 18 for stereo
  const bytesPerFrame = options.stereo ? 18 : 9;
  const data = new Uint8Array(frameCount * bytesPerFrame);

  // Initialize all frames with silence
  // AUDC1-4 = 0 (volume 0, pure tone)
  // AUDF1-4 = 0
  // AUDCTL = 0

  // Current register state (for smooth playback)
  const currentState = new Uint8Array(options.stereo ? 18 : 9);

  for (let frame = 0; frame < frameCount; frame++) {
    const frameWrites = frameGroups.get(frame) || [];
    const frameOffset = frame * bytesPerFrame;

    // Apply writes for this frame
    for (const write of frameWrites) {
      const reg = write.port & 0x0F; // POKEY register 0-15
      // AUDF1, AUDC1 .. AUDF4, AUDC4, AUDCTL = registers 0-8 in order. Second POKEY ($D210-$D218) fills bytes 9-17;
      // a mono file has no room for it, so its writes are dropped instead of overwriting the first chip.
      const second = (write.port & 0x10) !== 0;
      if (reg <= 8 && (!second || options.stereo)) currentState[(second ? 9 : 0) + reg] = write.data;
    }

    // Copy current state to frame
    data.set(currentState, frameOffset);
  }

  return { data, frameCount };
}

/**
 * Export register log to SAP format (TYPE B, see file header)
 */
export function exportToSAP(
  writes: RegisterWrite[],
  options: SAPExportOptions = {}
): Uint8Array {
  // Sort writes by timestamp
  const sortedWrites = [...writes].sort((a, b) => a.timestamp - b.timestamp);
  // A second POKEY's writes (port bit 0x10, see batchesToRegisterWrites) make the file stereo unless the caller says otherwise
  const opts: SAPExportOptions = { ...options, stereo: options.stereo ?? writes.some((w) => w.chipType === FurnaceChipType.POKEY && (w.port & 0x10) !== 0) };

  const { data: rawData, frameCount } = buildRawPOKEYData(sortedWrites, opts);
  const bytesPerFrame = opts.stereo ? 18 : 9;
  const samplesPerFrame = 44100 / sapTiming(opts).fps;
  const loopFrame = opts.loopPoint !== undefined ? Math.min(frameCount - 1, Math.max(0, Math.floor(opts.loopPoint / samplesPerFrame))) : 0;
  const { stream, loopOffset } = buildRegisterStream(rawData, bytesPerFrame, loopFrame);

  const lowLen = SAP_IO_START - SAP_DATA_ORG;
  if (stream.length > lowLen + (SAP_DATA_END - SAP_IO_END)) {
    throw new Error(`SAP: song too long for Atari memory (${stream.length} bytes of register data, room for ${lowLen + SAP_DATA_END - SAP_IO_END})`);
  }

  const headerBytes = new TextEncoder().encode(buildSAPHeader(opts, frameCount));
  const blocks = [
    binaryBlock(SAP_CODE_ORG, sapPlayerCode(SAP_DATA_ORG, sapStreamAddr(loopOffset))),
    binaryBlock(SAP_DATA_ORG, stream.subarray(0, lowLen)),
    ...(stream.length > lowLen ? [binaryBlock(SAP_IO_END, stream.subarray(lowLen))] : []),
  ];

  // Text header, $FF $FF, then Atari binary blocks (later blocks need no $FF $FF)
  const sap = new Uint8Array(headerBytes.length + 2 + blocks.reduce((n, b) => n + b.length, 0));
  sap.set(headerBytes, 0);
  sap[headerBytes.length] = 0xff;
  sap[headerBytes.length + 1] = 0xff;
  let at = headerBytes.length + 2;
  for (const b of blocks) { sap.set(b, at); at += b.length; }
  return sap;
}

/**
 * High-level export function
 */
export async function exportSAP(
  logData: Uint8Array,
  options: SAPExportOptions = {}
): Promise<Blob> {
  const writes = parseRegisterLog(logData);
  const sapData = exportToSAP(writes, options);
  return new Blob([sapData.buffer as ArrayBuffer], { type: 'application/octet-stream' });
}

/**
 * Check if log contains POKEY writes
 */
export function canExportSAP(writes: RegisterWrite[]): boolean {
  // Same filter buildRawPOKEYData uses, so SAP is offered exactly when it has data to write
  return writes.some(w => w.chipType === FurnaceChipType.POKEY);
}
