/**
 * USBSIDPico.ts
 *
 * USBSID-Pico device facade over the WebUSB or Web Serial transport.
 * Engines and SIDHardwareManager talk to this class; the transport layer
 * (USBSIDTransport.ts, USBSIDWebUSB.ts, USBSIDWebSerial.ts) is ported from
 * LouDnl/USBSID-Player (File author: LouD, GPL-2.0-or-later).
 *
 * Writes are cycled writes ([0x80|n, reg, val, cyc_hi, cyc_lo]); a write with no
 * explicit flush is pushed out on the next macrotask, so callers that never flush
 * (the jsSID bridge) still reach the board.
 */

import {
  USBSID_VID,
  USBSID_PID,
  CLOCK,
  CMD,
  CFG,
  type USBSIDTransportBase,
  type USBTransportKind,
  type USBSIDBoardConfig,
} from './USBSIDTransport';
import { USBSIDWebUSBTransport } from './USBSIDWebUSB';
import { USBSIDWebSerialTransport } from './USBSIDWebSerial';

export { USBSID_VID, USBSID_PID, CMD, CFG };
export type { USBTransportKind, USBSIDBoardConfig };

/** Clock ids, same order as the firmware table */
export const ClockRate = {
  DEFAULT: CLOCK.DEFAULT, // 1000000 Hz
  PAL: CLOCK.PAL,         //  985248 Hz
  NTSC: CLOCK.NTSC,       // 1022727 Hz
  DREAN: CLOCK.DREAN,     // 1023440 Hz
} as const;
export type ClockRateValue = typeof ClockRate[keyof typeof ClockRate];

export const AudioMode = { MONO: 0, STEREO: 1 } as const;

export type USBSIDState = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface USBSIDDeviceInfo {
  productName: string;
  serialNumber: string;
  vendorId: number;
  productId: number;
  transport: USBTransportKind;
}

type StateChangeCallback = (state: USBSIDState, info?: USBSIDDeviceInfo) => void;

/** Gap in C64 cycles given to writes that carry no timing */
const UNTIMED_WRITE_CYCLES = 6;
const TRANSPORT_KEY = 'devilbox-usbsid-transport';

export function isUSBTransportSupported(kind: USBTransportKind): boolean {
  return kind === 'webusb' ? USBSIDWebUSBTransport.isSupported() : USBSIDWebSerialTransport.isSupported();
}

/** The chosen USB transport; falls back to the one this browser has */
export function getUSBTransportKind(): USBTransportKind {
  let saved: string | null = null;
  try { saved = localStorage.getItem(TRANSPORT_KEY); } catch { /* no storage */ }
  if ((saved === 'webusb' || saved === 'webserial') && isUSBTransportSupported(saved)) return saved;
  return USBSIDWebUSBTransport.isSupported() || !USBSIDWebSerialTransport.isSupported() ? 'webusb' : 'webserial';
}

export function setUSBTransportKind(kind: USBTransportKind): void {
  try { localStorage.setItem(TRANSPORT_KEY, kind); } catch { /* no storage */ }
}

export class USBSIDPicoDevice {
  private transport: USBSIDTransportBase | null = null;
  private _state: USBSIDState = 'disconnected';
  private _writeCount = 0;
  private listeners = new Set<StateChangeCallback>();
  private flushScheduled = false;
  private unplugCleanup: (() => void) | null = null;
  private lastError = 0;

  get state(): USBSIDState { return this._state; }
  get writeCount(): number { return this._writeCount; }
  get isConnected(): boolean { return this._state === 'connected' && !!this.transport?.isOpen; }
  get transportKind(): USBTransportKind | null { return this.transport?.kind ?? null; }

  get deviceInfo(): USBSIDDeviceInfo | null {
    const t = this.transport;
    if (!t || !t.isOpen) return null;
    const dev = t instanceof USBSIDWebUSBTransport ? t.device : null;
    return {
      productName: t.productName || 'USBSID-Pico',
      serialNumber: dev?.serialNumber ?? '',
      vendorId: USBSID_VID,
      productId: USBSID_PID,
      transport: t.kind,
    };
  }

  onStateChange(cb: StateChangeCallback): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private setState(state: USBSIDState): void {
    this._state = state;
    this.listeners.forEach((cb) => cb(state, this.deviceInfo ?? undefined));
  }

  /** True when this browser has WebUSB or Web Serial */
  static isSupported(): boolean {
    return USBSIDWebUSBTransport.isSupported() || USBSIDWebSerialTransport.isSupported();
  }

  private makeTransport(kind: USBTransportKind): USBSIDTransportBase {
    const t = kind === 'webusb' ? new USBSIDWebUSBTransport() : new USBSIDWebSerialTransport();
    t.onError = (err) => {
      const now = Date.now();
      if (now - this.lastError > 2000) console.warn(`[USBSID ${kind}] transfer failed:`, err);
      this.lastError = now;
    };
    return t;
  }

  /** Show the browser picker for the chosen transport and connect (needs a user gesture) */
  init(kind: USBTransportKind = getUSBTransportKind()): Promise<boolean> {
    return this.open(kind, (t) => t.connect());
  }

  /** Reopen a board this site was granted earlier, no picker */
  reconnect(kind: USBTransportKind = getUSBTransportKind()): Promise<boolean> {
    if (this.isConnected && this.transport?.kind === kind) return Promise.resolve(true);
    return this.open(kind, (t) => t.connectGranted(), true);
  }

  private async open(
    kind: USBTransportKind,
    how: (t: USBSIDTransportBase) => Promise<boolean>,
    quiet = false,
  ): Promise<boolean> {
    if (!isUSBTransportSupported(kind)) {
      if (!quiet) this.setState('error');
      return false;
    }
    await this.close();
    const t = this.makeTransport(kind);
    this.setState('connecting');
    try {
      if (!(await how(t))) {
        this.setState('disconnected');
        return false;
      }
    } catch (err) {
      console.warn(`[USBSID ${kind}] connect failed:`, err);
      this.setState(quiet ? 'disconnected' : 'error');
      return false;
    }
    this.transport = t;
    this.watchUnplug(kind);
    setUSBTransportKind(kind);
    this.setState('connected');
    return true;
  }

  private watchUnplug(kind: USBTransportKind): void {
    const onDisconnect = (): void => {
      // shortcut: any disconnect event closes the open board, fine for one board per page
      void this.close();
    };
    if (kind === 'webusb') {
      const usb = navigator.usb;
      if (!usb) return;
      usb.addEventListener('disconnect', onDisconnect);
      this.unplugCleanup = () => usb.removeEventListener('disconnect', onDisconnect);
    } else {
      const serial = navigator.serial;
      if (!serial) return;
      serial.addEventListener('disconnect', onDisconnect);
      this.unplugCleanup = () => serial.removeEventListener('disconnect', onDisconnect);
    }
  }

  async close(): Promise<void> {
    this.unplugCleanup?.();
    this.unplugCleanup = null;
    const t = this.transport;
    this.transport = null;
    if (t) {
      try { t.flush(); } catch { /* closing anyway */ }
      await t.disconnect();
    }
    if (this._state !== 'disconnected') this.setState('disconnected');
  }

  /** Untimed register write. reg is 0x00-0x1F on chip 0-3 */
  write(chip: number, reg: number, value: number, flush = false): void {
    this.writeCycled(UNTIMED_WRITE_CYCLES, chip, reg, value);
    if (flush) this.flush();
    else this.scheduleFlush();
  }

  /** Cycle-timed register write; call flush() at the frame boundary */
  writeCycled(cycles: number, chip: number, reg: number, value: number): void {
    const t = this.transport;
    if (!t) return;
    t.writeCycled(((chip & 3) << 5) | (reg & 0x1f), value, cycles);
    this._writeCount++;
  }

  flush(): void {
    this.transport?.flush();
  }

  private scheduleFlush(): void {
    if (this.flushScheduled) return;
    this.flushScheduled = true;
    setTimeout(() => {
      this.flushScheduled = false;
      this.flush();
    }, 0);
  }

  async resetSID(): Promise<void> { this.transport?.resetSID(); }
  pause(): void { this.transport?.pause(); }
  unpause(): void { this.transport?.unpause(); }
  setClock(rate: ClockRateValue): void { this.transport?.setClock(rate); }
  setAudioMode(stereo: boolean): void { this.transport?.setAudioMode(stereo); }

  /** Chips per socket, bounded wait; null when the board does not answer */
  async readBoardConfig(): Promise<USBSIDBoardConfig | null> {
    return this.transport ? this.transport.readBoardConfig() : null;
  }
}

let instance: USBSIDPicoDevice | null = null;

export function getUSBSIDPico(): USBSIDPicoDevice {
  if (!instance) instance = new USBSIDPicoDevice();
  return instance;
}
