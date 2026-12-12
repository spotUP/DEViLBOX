import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { packDosRad, packDosA2m, dosComExportAvailable, DOS_COM_MAX_BYTES } from '../dosRadExport';

const root = resolve(__dirname, '../../../../..');
const driver = new Uint8Array(readFileSync(resolve(root, 'public/dos/radplay.com')));
const rad = new Uint8Array(readFileSync(resolve(root, 'public/data/songs/ad-lib/Reality AdLib Tracker/Shayde/canon in d.rad')));

describe('packDosRad', () => {
  it('appends DBXR, the three text fields and the untouched tune after the driver', () => {
    const com = packDosRad(driver, rad, { title: 'Canon in D', author: 'Shayde' });
    expect(com.subarray(0, driver.length)).toEqual(driver);
    const tail = com.subarray(driver.length);
    const head = 'DBXRCANON IN D\0SHAYDE\0\0';
    expect(String.fromCharCode(...tail.subarray(0, head.length))).toBe(head);
    expect(tail.subarray(head.length, head.length + rad.length)).toEqual(rad);
    expect(tail.subarray(head.length + rad.length)).toEqual(new Uint8Array(16));
  });

  it('keeps fields printable ASCII so no zero ends one early', () => {
    const com = packDosRad(driver, rad, { title: 'Ack\0å', author: '' });
    expect(String.fromCharCode(...com.subarray(driver.length, driver.length + 10))).toBe('DBXRACK??\0');
  });

  it('rejects non-RAD data and songs past one 64 KB segment', () => {
    expect(() => packDosRad(driver, new Uint8Array(64), { title: '', author: '' })).toThrow(/Reality/);
    const big = new Uint8Array(DOS_COM_MAX_BYTES);
    big.set(rad.subarray(0, 0x12));
    expect(() => packDosRad(driver, big, { title: '', author: '' })).toThrow(/too large/);
  });
});

describe('packDosA2m', () => {
  const exe = new Uint8Array(readFileSync(resolve(root, 'public/dos/a2mplay.exe')));
  const a2m = new Uint8Array(readFileSync(resolve(root, 'public/data/songs/ad-lib/AdLib Tracker 2/Diode Milliampere/squanchy.a2m')));

  it('appends tail, tune length and the untouched song, and re-stamps the MZ size', () => {
    const out = packDosA2m(exe, a2m, { title: 'Squanchy', author: '' });
    const view = new DataView(out.buffer);
    expect(out.subarray(6, exe.length)).toEqual(exe.subarray(6));
    expect(view.getUint16(2, true)).toBe(out.length % 512);
    expect(view.getUint16(4, true)).toBe(Math.ceil(out.length / 512));
    expect(view.getUint32(out.length - a2m.length - 4, true)).toBe(a2m.length);
    expect(out.subarray(out.length - a2m.length)).toEqual(a2m);
    expect(String.fromCharCode(...out.subarray(exe.length, exe.length + 12))).toBe('DBXRSQUANCHY');
  });

  it('rejects non-A2M data and enables export only for RAD or A2M songs', () => {
    expect(() => packDosA2m(exe, rad, { title: '', author: '' })).toThrow(/Adlib Tracker II/);
    expect(dosComExportAvailable(null, a2m.slice().buffer)).toBe(true);
    expect(dosComExportAvailable(null, rad.slice().buffer)).toBe(false);
    expect(dosComExportAvailable(rad, null)).toBe(true);
  });
});
