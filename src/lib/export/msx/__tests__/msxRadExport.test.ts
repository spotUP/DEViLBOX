import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { packMsxRad, msxRomExportAvailable, MSX_ROM_BYTES, MSX_DRIVER_BYTES } from '../msxRadExport';

const root = resolve(__dirname, '../../../../..');
const driver = new Uint8Array(readFileSync(resolve(root, 'public/msx/radplay.bin')));
const rad = new Uint8Array(readFileSync(resolve(root, 'public/data/songs/ad-lib/Reality AdLib Tracker/Shayde/canon in d.rad')));

describe('packMsxRad', () => {
  it('lays out driver, DBXR text tail and the untouched tune in a 48 KB FFh-padded cartridge', () => {
    const rom = packMsxRad(driver, rad, { title: 'Canon in D', author: 'Shayde' });
    expect(rom.length).toBe(MSX_ROM_BYTES);
    expect(rom.subarray(0, MSX_DRIVER_BYTES)).toEqual(driver);
    const head = 'DBXRCANON IN D\0SHAYDE\0\0';
    expect(String.fromCharCode(...rom.subarray(MSX_DRIVER_BYTES, MSX_DRIVER_BYTES + head.length))).toBe(head);
    const at = MSX_DRIVER_BYTES + head.length;
    expect(rom.subarray(at, at + rad.length)).toEqual(rad);
    expect(rom.subarray(at + rad.length).every((b) => b === 0xFF)).toBe(true);
  });

  it('rejects a driver without the AB cartridge header, non-RAD data and tunes past 48 KB', () => {
    expect(() => packMsxRad(driver.slice(0, 0x4000), rad, { title: '', author: '' })).toThrow(/cartridge/);
    expect(() => packMsxRad(driver, new Uint8Array(64), { title: '', author: '' })).toThrow(/Reality/);
    const big = new Uint8Array(MSX_ROM_BYTES - MSX_DRIVER_BYTES);
    big.set(rad.subarray(0, 0x12));
    expect(() => packMsxRad(driver, big, { title: '', author: '' })).toThrow(/too large/);
  });

  it('offers the export only for RAD songs', () => {
    expect(msxRomExportAvailable(rad)).toBe(true);
    expect(msxRomExportAvailable(null)).toBe(false);
  });
});
