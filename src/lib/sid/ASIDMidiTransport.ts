/**
 * ASIDMidiTransport.ts
 *
 * ASID over Web MIDI, as the USBSID-Pico firmware and other ASID receivers expect it.
 *
 * Ported from LouDnl/USBSID-Player web/asid-midi.js (itself a port of the player's asid.cpp).
 * File author: LouD, Copyright (c) 2026 LouD.
 * Upstream licence: GNU GPL version 2 or (at your option) any later version.
 *
 * Protocol:
 *   F0 2D 4C F7                  start ASID playback (the receiver ignores snapshots before it)
 *   F0 2D 4D F7                  stop ASID playback
 *   F0 2D 4E|50|51|52 <mask x4> <msb x4> <data...> F7
 *                                one register snapshot per SID, 28 slots in REGMAP order
 *   F0 2D 60 <pairs-1> <msb...> <data...> F7   FM/OPL address and data pairs
 * Writes are collected per frame; flush() sends the snapshot.
 */

const ASID_MFR = 0x2d;
const CMD_START = 0x4c;
const CMD_STOP = 0x4d;
const SID_CMD = [0x4e, 0x50, 0x51, 0x52];
const REGMAP = [0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 17, 19, 20, 21, 22, 23, 24, 4, 11, 18, 25, 26, 27];
/** Second gate write of a frame goes to these slots */
const GATE_SHADOW: Record<number, number> = { 0x04: 0x19, 0x0b: 0x1a, 0x12: 0x1b };
const FM_ADDR_REG = 0x80;
const FM_DATA_REG = 0x90;
const FM_CMD = 0x60;
const FM_MAX_PAIRS = 16;

interface ChipFrame {
  reg: Uint8Array;
  modified: Uint8Array;
}

/** Minimal output surface, a Web MIDI MIDIOutput satisfies it */
export interface ASIDOutput {
  send(data: number[] | Uint8Array): void;
}

export class ASIDMidiTransport {
  private out: ASIDOutput | null = null;
  private chips: ChipFrame[] = Array.from({ length: 4 }, () => ({
    reg: new Uint8Array(28),
    modified: new Uint8Array(28),
  }));
  private fmAddr = 0;
  private fmPairs: number[] = [];
  private started = false;
  onWrite: ((reg: number, val: number) => void) | null = null;

  get isOpen(): boolean { return this.out !== null; }

  /** Attach an output and start ASID playback on it */
  open(out: ASIDOutput): void {
    if (this.out !== out) this.started = false;
    this.out = out;
    this.playbackStart();
  }

  close(): void {
    this.playbackStop();
    this.out = null;
  }

  playbackStart(): void {
    this.clearAll();
    this.send([0xf0, ASID_MFR, CMD_START, 0xf7]);
    this.started = true;
  }

  playbackStop(): void {
    this.clearAll();
    if (this.started) this.send([0xf0, ASID_MFR, CMD_STOP, 0xf7]);
    this.started = false;
  }

  /** reg carries the chip in bits 5-6; $80/$90 are FM/OPL address/data */
  writeCycled(reg: number, val: number, _cycles = 0): void {
    if (!this.out) return;
    if (!this.started) this.playbackStart();
    this.onWrite?.(reg, val);
    const data = val & 0xff;
    if (reg === FM_ADDR_REG) { this.fmAddr = data; return; }
    if (reg === FM_DATA_REG) {
      this.fmPairs.push(this.fmAddr, data);
      if (this.fmPairs.length >= FM_MAX_PAIRS * 2) this.flushFm();
      return;
    }
    const r = reg & 0x1f;
    // $19-$1b are the gate shadow slots; tunes clearing $d400-$d41f would repeat a gate write
    if (r > 0x18) return;
    const c = this.chips[(reg >> 5) & 0x03];
    if (c.modified[r] === 0) {
      c.reg[r] = data;
      c.modified[r] = 1;
      return;
    }
    switch (r) {
      case 0x04: case 0x0b: case 0x12: {
        const shadow = GATE_SHADOW[r];
        if (c.modified[shadow] !== 0) {
          this.flush();
          c.reg[r] = data; c.modified[r] = 1;
        } else {
          c.reg[shadow] = data; c.modified[shadow] = 1;
        }
        break;
      }
      case 0x16: case 0x17: case 0x18:
        // filter and volume have no shadow; order is audible
        this.flush();
        c.reg[r] = data; c.modified[r] = 1;
        break;
      default:
        c.reg[r] = data;
    }
  }

  /** Frame boundary: one snapshot per SID with changes */
  flush(): void {
    if (!this.out) return;
    this.flushFm();
    for (let sid = 0; sid < this.chips.length; sid++) {
      const c = this.chips[sid];
      let mask = 0;
      let msb = 0;
      for (let i = 0; i < 28; i++) {
        const j = REGMAP[i];
        if (c.modified[j] !== 0) mask |= 1 << i;
        if (c.reg[j] > 0x7f) msb |= 1 << i;
      }
      if (mask === 0) continue;
      const msg = [0xf0, ASID_MFR, SID_CMD[sid],
        mask & 0x7f, (mask >> 7) & 0x7f, (mask >> 14) & 0x7f, (mask >> 21) & 0x7f,
        msb & 0x7f, (msb >> 7) & 0x7f, (msb >> 14) & 0x7f, (msb >> 21) & 0x7f];
      for (let i = 0; i < 28; i++) {
        const j = REGMAP[i];
        if (c.modified[j] !== 0) msg.push(c.reg[j] & 0x7f);
      }
      msg.push(0xf7);
      this.send(msg);
      c.modified.fill(0);
    }
  }

  /** Silence by leaving ASID mode; the next write starts it again */
  resetSID(): void { this.playbackStop(); }

  private flushFm(): void {
    const n = this.fmPairs.length;
    if (n === 0) return;
    const maskBytes = Math.floor((n - 1) / 7) + 1;
    const msg = [0xf0, ASID_MFR, FM_CMD, n / 2 - 1];
    for (let i = 0; i < maskBytes; i++) msg.push(0);
    for (let i = 0; i < n; i++) {
      if (this.fmPairs[i] & 0x80) msg[4 + Math.floor(i / 7)] |= 1 << (i % 7);
      msg.push(this.fmPairs[i] & 0x7f);
    }
    msg.push(0xf7);
    this.send(msg);
    this.fmPairs.length = 0;
  }

  private clearAll(): void {
    for (const c of this.chips) c.modified.fill(0);
    this.fmPairs.length = 0;
  }

  private send(msg: number[]): void {
    if (!this.out) return;
    try {
      this.out.send(msg);
    } catch (err) {
      console.warn('[ASID] send failed:', err);
    }
  }
}
