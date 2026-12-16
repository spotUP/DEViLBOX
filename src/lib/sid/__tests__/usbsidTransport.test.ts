/**
 * Byte layout of the USBSID-Pico transports against the upstream
 * USBSID-Player web/usbsid-*.js and asid-midi.js (LouD, GPL-2.0-or-later).
 */
import { describe, it, expect } from 'vitest';
import { USBSIDWebUSBTransport } from '../USBSIDWebUSB';
import { USBSIDWebSerialTransport } from '../USBSIDWebSerial';
import { ASIDMidiTransport } from '../ASIDMidiTransport';

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

function fakeUSBDevice() {
  const out: Uint8Array[] = [];
  const control: USBControlTransferParameters[] = [];
  let altSelected = false;
  const iface = {
    interfaceNumber: 2,
    claimed: false,
    alternates: [{
      interfaceClass: 0xff,
      endpoints: [
        { endpointNumber: 3, direction: 'out' },
        { endpointNumber: 4, direction: 'in' },
      ],
    }],
  };
  const dev = {
    opened: false,
    configuration: null as unknown,
    productName: 'USBSID-Pico',
    async open() { dev.opened = true; },
    async selectConfiguration() { dev.configuration = { interfaces: [iface] }; },
    async claimInterface() { iface.claimed = true; },
    async selectAlternateInterface() { altSelected = true; },
    async controlTransferOut(setup: USBControlTransferParameters) { control.push(setup); return { status: 'ok' }; },
    async transferOut(_ep: number, data: Uint8Array) { out.push(new Uint8Array(data)); return { status: 'ok' }; },
    async close() { dev.opened = false; },
    async releaseInterface() { iface.claimed = false; },
  };
  return { dev: dev as unknown as USBDevice, out, control, altSelected: () => altSelected };
}

class TestSerial extends USBSIDWebSerialTransport {
  sent: Uint8Array[] = [];
  openForTest(): void { this._open = true; }
  protected override async transfer(buf: Uint8Array): Promise<void> { this.sent.push(new Uint8Array(buf)); }
}

describe('USBSID WebUSB transport', () => {
  it('opens like upstream: control 0x22 value 1, no alternate select', async () => {
    const f = fakeUSBDevice();
    const t = new USBSIDWebUSBTransport();
    expect(await t.openDevice(f.dev)).toBe(true);
    expect(f.altSelected()).toBe(false);
    expect(f.control).toEqual([{ requestType: 'class', recipient: 'interface', request: 0x22, value: 1, index: 2 }]);
  });

  it('sends a cycled write as [0x80|len, reg, val, cyc_hi, cyc_lo] without a 64 byte pad', async () => {
    const f = fakeUSBDevice();
    const t = new USBSIDWebUSBTransport();
    await t.openDevice(f.dev);
    t.writeCycled(0x04, 0x41, 0x0106);
    t.flush();
    await tick();
    expect(Array.from(f.out[0])).toEqual([0x84, 0x04, 0x41, 0x01, 0x06]);
  });

  it('coalesces slots as (n-1)*64 + last length and uses 6 byte commands', async () => {
    const f = fakeUSBDevice();
    const t = new USBSIDWebUSBTransport();
    await t.openDevice(f.dev);
    for (let i = 0; i < 16; i++) t.writeCycled(i, i, 1); // 15 frames fill one slot, 1 frame in the next
    t.command(0x0e, 1);
    await tick();
    const all = f.out.flatMap((b) => Array.from(b));
    expect(f.out.length).toBe(1);
    expect(f.out[0].length).toBe(2 * 64 + 6);
    expect(all[0]).toBe(0x80 | 60);
    expect(all.slice(64, 69)).toEqual([0x84, 15, 15, 0, 1]);
    expect(all.slice(128)).toEqual([0xce, 1, 0, 0, 0, 0]);
  });

  it('sends clock config as [0xD2, 0x50, id, 0, 0, 0]', async () => {
    const f = fakeUSBDevice();
    const t = new USBSIDWebUSBTransport();
    await t.openDevice(f.dev);
    t.setClock(1);
    await tick();
    expect(Array.from(f.out[0])).toEqual([0xd2, 0x50, 1, 0, 0, 0]);
  });
});

describe('USBSID Web Serial transport', () => {
  it('pads every command to a whole 64 byte slot', async () => {
    const t = new TestSerial();
    t.openForTest();
    t.writeCycled(0x18, 0x0f, 6);
    t.flush();
    await tick();
    expect(t.sent[0].length).toBe(64);
    expect(Array.from(t.sent[0].slice(0, 5))).toEqual([0x84, 0x18, 0x0f, 0, 6]);
    expect(t.sent[0].slice(5).every((b) => b === 0)).toBe(true);
  });
});

describe('ASID MIDI transport', () => {
  it('starts with F0 2D 4C F7 and sends a 0x4E snapshot with mask and MSB bytes', () => {
    const sent: number[][] = [];
    const a = new ASIDMidiTransport();
    a.open({ send: (d) => { sent.push(Array.from(d)); } });
    a.writeCycled(0x00, 0x81);
    a.flush();
    expect(sent[0]).toEqual([0xf0, 0x2d, 0x4c, 0xf7]);
    expect(sent[1]).toEqual([0xf0, 0x2d, 0x4e, 1, 0, 0, 0, 1, 0, 0, 0, 0x01, 0xf7]);
  });

  it('puts a second gate write of a frame in shadow slot 0x19', () => {
    const sent: number[][] = [];
    const a = new ASIDMidiTransport();
    a.open({ send: (d) => { sent.push(Array.from(d)); } });
    a.writeCycled(0x04, 0x41);
    a.writeCycled(0x04, 0x40);
    a.flush();
    const snap = sent[sent.length - 1];
    // REGMAP index 22 is $04, index 25 is shadow $19: mask byte 3 (bits 21..27) = bits 1 and 4
    expect(snap.slice(3, 7)).toEqual([0, 0, 0, (1 << 1) | (1 << 4)]);
    expect(snap.slice(11, 13)).toEqual([0x41, 0x40]);
  });

  it('sends STOP F0 2D 4D F7 on close only after playback started', () => {
    const sent: number[][] = [];
    const a = new ASIDMidiTransport();
    a.open({ send: (d) => { sent.push(Array.from(d)); } });
    a.writeCycled(0x18, 0x0f);
    a.close();
    expect(sent[sent.length - 1]).toEqual([0xf0, 0x2d, 0x4d, 0xf7]);
  });
});
