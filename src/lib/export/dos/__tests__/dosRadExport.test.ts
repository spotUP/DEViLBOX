import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { packDosRad, DOS_COM_MAX_BYTES } from '../dosRadExport';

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
    expect(tail.subarray(head.length)).toEqual(rad);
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
