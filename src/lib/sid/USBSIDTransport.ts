/**
 * USBSIDTransport.ts
 *
 * Shared packet layer for the USBSID-Pico WebUSB and Web Serial backends.
 *
 * Ported from LouDnl/USBSID-Player web/usbsid-transport.js, usbsid-webusb.js
 * and usbsid-webserial.js.
 * File author: LouD, Copyright (c) 2026 LouD.
 * Upstream licence: GNU GPL version 2 or (at your option) any later version.
 *
 * Wire format (firmware usbsid.c):
 *   cycled write   [0x80 | nbytes, (reg, val, cyc_hi, cyc_lo) * frames], at most 15 frames
 *   command        [0xC0 | sub, b1, 0, 0, 0, 0]
 *   config         [0xD2, sub, item, 0, 0, 0]
 * Every command starts on a 64 byte slot. Up to 8 slots go out in one transfer.
 */

export const USBSID_VID = 0xcafe;
export const USBSID_PID = 0x4011;

export const SLOT = 64;
export const MAX_FRAMES = 15;
export const CYCLED_CMD = 0x80;
export const COMMAND_CMD = 0xc0;
export const CFG_CMD = 0xd2;
const COALESCE = 8;
const MAX_QUEUE = 256;
const MAX_INFLIGHT = 32;

/** Command packet sub ids (0xC0 | sub) */
export const CMD = {
  PAUSE: 10,
  UNPAUSE: 11,
  MUTE: 12,
  UNMUTE: 13,
  RESET_SID: 14,
} as const;

/** Config sub ids (0xD2, sub, item) */
export const CFG = {
  READ_SOCKETCFG: 0x37,
  READ_FMOPLSID: 0x3a,
  SET_CLOCK: 0x50,
  TOGGLE_AUDIO: 0x88,
  SET_AUDIO: 0x89,
} as const;

/** Clock ids, same order as the firmware table */
export const CLOCK = { DEFAULT: 0, PAL: 1, NTSC: 2, DREAN: 3, NTSC2: 4 } as const;
export type ClockId = typeof CLOCK[keyof typeof CLOCK];

export type USBTransportKind = 'webusb' | 'webserial';

export interface USBSIDBoardConfig {
  sidsSocketOne: number;
  sidsSocketTwo: number;
  fmoplSid: number;
}

/** Chips on one socket from the socket config byte */
function chips(byte: number): number {
  return ((byte & 0xf0) >> 4) === 1 ? ((byte & 0x0f) === 1 ? 2 : 1) : 0;
}

export function parseSocketConfig(b: Uint8Array): { one: number; two: number } {
  return { one: chips(b[2] ?? 0), two: chips(b[5] ?? 0) };
}

/**
 * Packet assembly, slot coalescing and the bounded send queue.
 * Subclasses open the device and move bytes.
 */
export abstract class USBSIDTransportBase {
  abstract readonly kind: USBTransportKind;
  /** When true every transfer is a whole number of 64 byte slots (Web Serial) */
  protected abstract readonly fullSlots: boolean;
  /** Send one transfer; resolve when the device accepted it */
  protected abstract transfer(buf: Uint8Array): Promise<void>;
  /** One config request and its reply, null when the board is silent */
  protected abstract configRead(sub: number): Promise<Uint8Array | null>;
  abstract connect(): Promise<boolean>;
  abstract connectGranted(): Promise<boolean>;
  abstract disconnect(): Promise<void>;
  abstract get productName(): string;

  protected _open = false;
  /** Called per accepted SID write, for meters and tests */
  onWrite: ((reg: number, val: number) => void) | null = null;
  /** Called when a transfer fails, so the owner can mark the board lost */
  onError: ((err: unknown) => void) | null = null;

  private pkt = new Uint8Array(1 + MAX_FRAMES * 4);
  private pktFrames = 0;
  private batch = new Uint8Array(COALESCE * SLOT);
  private batchCount = 0;
  private lastLen = 0;
  private queue: Uint8Array[] = [];
  private inflight = 0;

  get isOpen(): boolean { return this._open; }
  get queueDepth(): number { return this.queue.length + this.inflight; }

  /** Hot path. reg carries the chip in bits 5-6 ($00-$1f chip one, $20-$3f chip two) */
  writeCycled(reg: number, val: number, cycles: number): void {
    if (!this._open || reg >= 0x80) return;
    const o = 1 + this.pktFrames * 4;
    const c = Math.max(0, Math.min(0xffff, cycles | 0));
    this.pkt[o] = reg & 0xff;
    this.pkt[o + 1] = val & 0xff;
    this.pkt[o + 2] = c >> 8;
    this.pkt[o + 3] = c & 0xff;
    this.pktFrames++;
    this.onWrite?.(reg, val);
    if (this.pktFrames >= MAX_FRAMES) this.flushPacket();
  }

  /** Frame boundary: push everything held back */
  flush(): void {
    this.flushPacket();
    this.flushBatch();
  }

  /** Drop anything half assembled */
  reset(): void {
    this.pktFrames = 0;
    this.batchCount = 0;
    this.lastLen = 0;
    this.queue.length = 0;
  }

  command(sub: number, b1 = 0): void {
    this.flushPacket();
    this.addToBatch(new Uint8Array([COMMAND_CMD | sub, b1, 0, 0, 0, 0]));
    this.flushBatch();
  }

  config(sub: number, item = 0): void {
    this.flushPacket();
    this.addToBatch(new Uint8Array([CFG_CMD, sub, item, 0, 0, 0]));
    this.flushBatch();
  }

  mute(): void { this.command(CMD.MUTE); }
  unmute(): void { this.command(CMD.UNMUTE); }
  pause(): void { this.command(CMD.PAUSE); }
  unpause(): void { this.command(CMD.UNPAUSE); }
  setClock(id: number): void { this.config(CFG.SET_CLOCK, id); }
  setAudioMode(stereo: boolean): void { this.config(CFG.SET_AUDIO, stereo ? 1 : 0); }

  /** Drop the backlog and silence the chips */
  resetSID(): void {
    this.reset();
    this.command(CMD.RESET_SID, 1);
  }

  async readBoardConfig(): Promise<USBSIDBoardConfig | null> {
    const cfg = await this.configRead(CFG.READ_SOCKETCFG);
    if (!cfg) return null;
    const parsed = parseSocketConfig(cfg);
    const fm = await this.configRead(CFG.READ_FMOPLSID);
    return {
      sidsSocketOne: parsed.one,
      sidsSocketTwo: parsed.two,
      fmoplSid: fm && fm.length ? (fm[0] || -1) : -1,
    };
  }

  private flushPacket(): void {
    if (this.pktFrames === 0) return;
    const n = this.pktFrames * 4;
    this.pkt[0] = CYCLED_CMD | n;
    this.addToBatch(this.pkt.slice(0, 1 + n));
    this.pktFrames = 0;
  }

  protected addToBatch(cmd: Uint8Array): void {
    const off = this.batchCount * SLOT;
    this.batch.fill(0, off, off + SLOT);
    this.batch.set(cmd, off);
    this.lastLen = cmd.length;
    this.batchCount++;
    if (this.batchCount >= COALESCE) this.flushBatch();
  }

  protected flushBatch(): void {
    if (this.batchCount === 0) return;
    // WebUSB: never end on a 64 byte boundary, a ZLP would replay. Serial: whole slots only.
    const len = this.fullSlots
      ? this.batchCount * SLOT
      : (this.batchCount - 1) * SLOT + this.lastLen;
    const buf = this.batch.slice(0, len);
    this.batchCount = 0;
    this.lastLen = 0;
    if (!this._open) return;
    if (this.queue.length >= MAX_QUEUE) this.queue.shift();
    this.queue.push(buf);
    this.pump();
  }

  private pump(): void {
    while (this._open && this.inflight < MAX_INFLIGHT && this.queue.length > 0) {
      const buf = this.queue.shift()!;
      this.inflight++;
      this.transfer(buf).then(
        () => { this.inflight--; this.pump(); },
        (err) => { this.inflight--; this.onError?.(err); },
      );
    }
  }
}

export function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
