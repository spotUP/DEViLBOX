/**
 * USBSIDWebSerial.ts
 *
 * Web Serial backend for USBSID-Pico (CDC interface). Reaches the board from
 * browsers without WebUSB (Firefox 151 and later).
 *
 * Ported from LouDnl/USBSID-Player web/usbsid-webserial.js.
 * File author: LouD, Copyright (c) 2026 LouD.
 * Upstream licence: GNU GPL version 2 or (at your option) any later version.
 *
 * Framing: every command occupies exactly one 64 byte slot and every write is a
 * whole number of slots. A misaligned write corrupts every command after it.
 * The firmware needs DTR and RTS set before it talks.
 */

import {
  USBSIDTransportBase,
  USBSID_VID,
  USBSID_PID,
  CFG_CMD,
  CFG,
  SLOT,
} from './USBSIDTransport';

const BAUD_RATE = 115200;
const REPLY_TIMEOUT_MS = 250;

export class USBSIDWebSerialTransport extends USBSIDTransportBase {
  readonly kind = 'webserial' as const;
  protected readonly fullSlots = true;
  private port: SerialPort | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private rx = new Uint8Array(0);
  private cfgChain: Promise<unknown> = Promise.resolve();

  static isSupported(): boolean {
    return typeof navigator !== 'undefined' && !!navigator.serial;
  }

  get productName(): string { return this.port ? 'USBSID-Pico (Web Serial)' : ''; }

  async connect(): Promise<boolean> {
    if (!USBSIDWebSerialTransport.isSupported()) return false;
    // No picker filter: the probe identifies the SID port among the board's CDC ports
    this.port = await navigator.serial.requestPort();
    return this.openPort();
  }

  async connectGranted(): Promise<boolean> {
    if (!USBSIDWebSerialTransport.isSupported()) return false;
    const ports = await navigator.serial.getPorts();
    for (const p of ports) {
      const info = p.getInfo();
      if (info.usbVendorId !== USBSID_VID || info.usbProductId !== USBSID_PID) continue;
      this.port = p;
      if (await this.openPort()) return true;
    }
    this.port = null;
    return false;
  }

  /** Open an already chosen port (tests, adopted ports) */
  async openPort(port: SerialPort | null = this.port): Promise<boolean> {
    if (!port) return false;
    this.port = port;
    try {
      await port.open({ baudRate: BAUD_RATE, bufferSize: 4096 });
      await port.setSignals?.({ dataTerminalReady: true, requestToSend: true });
      if (!port.writable) throw new Error('port not writable');
      this.writer = port.writable.getWriter();
      this.startReader(port);
      this.reset();
      this._open = true;
    } catch (err) {
      console.warn('[USBSID serial] cannot open the port:', err);
      await this.disconnect();
      return false;
    }
    // Bytes left from an earlier session must not pass as the first reply
    await this.discardInput(50, 300);
    const cfg = await this.configRead(CFG.READ_SOCKETCFG);
    if (!cfg || cfg.length <= 5) {
      console.warn('[USBSID serial] that port did not answer as a USBSID-Pico; try another port');
      await this.disconnect();
      return false;
    }
    return true;
  }

  async disconnect(): Promise<void> {
    this._open = false;
    this.reset();
    this.rx = new Uint8Array(0);
    const { reader, writer, port } = this;
    this.reader = null;
    this.writer = null;
    this.port = null;
    if (reader) {
      try { await reader.cancel(); } catch { /* gone */ }
      try { reader.releaseLock(); } catch { /* gone */ }
    }
    if (writer) {
      try { writer.releaseLock(); } catch { /* gone */ }
    }
    if (port) {
      try { await port.close(); } catch { /* gone */ }
    }
  }

  protected async transfer(buf: Uint8Array): Promise<void> {
    if (buf.length % SLOT !== 0) {
      console.error('[USBSID serial] refusing a write of', buf.length, 'bytes, not a multiple of', SLOT);
      return;
    }
    const w = this.writer;
    if (!w) return;
    await w.ready;
    await w.write(buf);
  }

  protected configRead(sub: number): Promise<Uint8Array | null> {
    const run = this.cfgChain.then(() => this.configExchange(sub));
    this.cfgChain = run.catch(() => null);
    return run.catch(() => null);
  }

  private async configExchange(sub: number): Promise<Uint8Array | null> {
    if (!this._open) return null;
    this.flushBatch();
    // A late reply to an earlier question must not pass as this answer
    this.rx = new Uint8Array(0);
    this.addToBatch(new Uint8Array([CFG_CMD, sub & 0xff, 0, 0, 0, 0]));
    this.flushBatch();
    // Socket config replies are 12 bytes, single values 1: accept what arrived at the timeout
    const t0 = Date.now();
    while (Date.now() - t0 < REPLY_TIMEOUT_MS && this.rx.length < 12) {
      await new Promise((r) => setTimeout(r, 5));
    }
    if (this.rx.length === 0) return null;
    const out = this.rx;
    this.rx = new Uint8Array(0);
    return out;
  }

  private async discardInput(quietMs: number, capMs: number): Promise<void> {
    const t0 = Date.now();
    let last = t0;
    for (;;) {
      await new Promise((r) => setTimeout(r, 10));
      const now = Date.now();
      if (this.rx.length > 0) { this.rx = new Uint8Array(0); last = now; }
      if (now - last >= quietMs || now - t0 >= capMs) break;
    }
  }

  private startReader(port: SerialPort): void {
    void (async () => {
      while (port.readable && this.port === port) {
        let reader: ReadableStreamDefaultReader<Uint8Array>;
        try { reader = port.readable.getReader(); } catch { break; }
        this.reader = reader;
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value && value.length) {
              const merged = new Uint8Array(this.rx.length + value.length);
              merged.set(this.rx, 0);
              merged.set(value, this.rx.length);
              this.rx = merged;
            }
          }
        } catch {
          // an unplugged board lands here
        } finally {
          try { reader.releaseLock(); } catch { /* gone */ }
        }
        if (this.reader !== reader || !this._open) break;
        this.reader = null;
      }
    })();
  }
}
