/**
 * USBSIDWebUSB.ts
 *
 * WebUSB backend for USBSID-Pico (vendor interface, class 0xFF).
 *
 * Ported from LouDnl/USBSID-Player web/usbsid-webusb.js.
 * File author: LouD, Copyright (c) 2026 LouD.
 * Upstream licence: GNU GPL version 2 or (at your option) any later version.
 *
 * Connect order matters:
 *   - no selectAlternateInterface: SET_INTERFACE resets the host data toggles
 *     and the board drops the first packet after it
 *   - no clearHalt: it crashes Chromium on Windows
 *   - class request 0x22 (SET_CONTROL_LINE_STATE, DTR) enables the vendor endpoint,
 *     then 100 ms settle before the first write
 */

import {
  USBSIDTransportBase,
  USBSID_VID,
  USBSID_PID,
  CFG_CMD,
  SLOT,
  delay,
} from './USBSIDTransport';

const CONFIG_TIMEOUT_MS = 2000;
const ZLP_READ_ATTEMPTS = 4;

export class USBSIDWebUSBTransport extends USBSIDTransportBase {
  readonly kind = 'webusb' as const;
  protected readonly fullSlots = false;
  private dev: USBDevice | null = null;
  private epOut = 0;
  private epIn = 0;
  private iface = 0;
  private cfgChain: Promise<unknown> = Promise.resolve();

  static isSupported(): boolean {
    return typeof navigator !== 'undefined' && !!navigator.usb;
  }

  get productName(): string { return this.dev?.productName ?? ''; }
  get device(): USBDevice | null { return this.dev; }

  async connect(): Promise<boolean> {
    if (!USBSIDWebUSBTransport.isSupported()) return false;
    const dev = await navigator.usb.requestDevice({
      filters: [{ vendorId: USBSID_VID, productId: USBSID_PID }],
    });
    return this.openDevice(dev);
  }

  async connectGranted(): Promise<boolean> {
    if (!USBSIDWebUSBTransport.isSupported()) return false;
    const devs = await navigator.usb.getDevices();
    const dev = devs.find((d) => d.vendorId === USBSID_VID && d.productId === USBSID_PID);
    return dev ? this.openDevice(dev) : false;
  }

  async openDevice(dev: USBDevice): Promise<boolean> {
    if (!dev.opened) await dev.open();
    if (dev.configuration === null) await dev.selectConfiguration(1);
    const cfg = dev.configuration;
    if (!cfg) throw new Error('USBSID-Pico has no USB configuration');
    let found = false;
    for (const itf of cfg.interfaces) {
      for (const alt of itf.alternates) {
        if (alt.interfaceClass !== 0xff) continue;
        for (const ep of alt.endpoints) {
          if (ep.direction === 'out') this.epOut = ep.endpointNumber;
          else this.epIn = ep.endpointNumber;
        }
        this.iface = itf.interfaceNumber;
        found = true;
        break;
      }
      if (found) break;
    }
    if (!found) throw new Error('USBSID-Pico vendor interface not found');
    if (!cfg.interfaces.find((i) => i.interfaceNumber === this.iface)?.claimed) {
      await dev.claimInterface(this.iface);
    }
    await dev.controlTransferOut({
      requestType: 'class',
      recipient: 'interface',
      request: 0x22,
      value: 0x01,
      index: this.iface,
    });
    await delay(100);
    this.dev = dev;
    this.reset();
    this._open = true;
    return true;
  }

  async disconnect(): Promise<void> {
    this._open = false;
    this.reset();
    const dev = this.dev;
    this.dev = null;
    if (!dev) return;
    try { await dev.releaseInterface(this.iface); } catch { /* already gone */ }
    try { await dev.close(); } catch { /* already gone */ }
  }

  protected async transfer(buf: Uint8Array): Promise<void> {
    if (!this.dev) return;
    await this.dev.transferOut(this.epOut, buf);
  }

  /**
   * Serialised config read, bounded by CONFIG_TIMEOUT_MS. transferIn cannot be
   * cancelled: a late reply stays on the chain and is consumed there.
   */
  protected configRead(sub: number): Promise<Uint8Array | null> {
    const read = this.cfgChain.then(() => this.configReadOnce(sub));
    this.cfgChain = read.catch(() => null);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const bound = new Promise<null>((res) => { timer = setTimeout(() => res(null), CONFIG_TIMEOUT_MS); });
    return Promise.race([read.catch(() => null), bound]).finally(() => clearTimeout(timer));
  }

  private async configReadOnce(sub: number): Promise<Uint8Array | null> {
    if (!this._open || !this.dev) return null;
    this.flushBatch();
    await this.dev.transferOut(this.epOut, new Uint8Array([CFG_CMD, sub & 0xff, 0, 0, 0, 0]));
    // A 64 byte reply is followed by a ZLP, seen as an empty result on the next read
    for (let i = 0; i < ZLP_READ_ATTEMPTS; i++) {
      const r = await this.dev.transferIn(this.epIn, SLOT);
      if (r.data && r.data.byteLength > 0) {
        return new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength);
      }
    }
    return null;
  }
}
