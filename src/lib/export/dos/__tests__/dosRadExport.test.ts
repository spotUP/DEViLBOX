import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { packDosRad, packDosA2m, packDosAdl, adlPlayerFile, dosComExportAvailable, DOS_COM_MAX_BYTES } from '../dosRadExport';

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

describe('packDosAdl', () => {
  const exe = new Uint8Array(readFileSync(resolve(root, 'public/dos/adlplay.exe')));
  const d00 = (hz: number) => { const t = new Uint8Array(64); t.set([0x4A, 0x43, 0x48, 0x26, 0x02, 0x66, 0, 0, hz]); return t; };

  it('appends tune length, extension and the untouched song', () => {
    const tune = new Uint8Array([1, 2, 3, 4, 5]);
    const out = packDosAdl(exe, tune, 'hsc', { title: 'T', author: '' });
    const view = new DataView(out.buffer);
    expect(view.getUint32(out.length - 13, true)).toBe(5);
    expect([...out.subarray(out.length - 9)]).toEqual([0x68, 0x73, 0x63, 0, 1, 2, 3, 4, 5]);
    expect(view.getUint16(4, true)).toBe(Math.ceil(out.length / 512));
  });

  it('refuses a D00 rate the PC timer cannot reach', () => {
    expect(() => packDosAdl(exe, d00(18), 'd00', { title: '', author: '' })).toThrow(/slower than the PC timer/);
    expect(packDosAdl(exe, d00(70), 'd00', { title: '', author: '' }).length).toBeGreaterThan(exe.length);
  });

  it('refuses CMF and LAA files the player cannot time', () => {
    const text = { title: '', author: '' };
    const cmf = new Uint8Array(0x40);
    cmf.set([0x43, 0x54, 0x4D, 0x46]);
    expect(() => packDosAdl(exe, cmf, 'cmf', text)).toThrow(/no tick rate/);
    cmf[12] = 96;
    expect(packDosAdl(exe, cmf, 'cmf', text).length).toBeGreaterThan(exe.length);
    expect(() => packDosAdl(exe, cmf, 'laa', text)).toThrow(/Not a LucasArts/);
    const old = new Uint8Array(0x100);
    old.set([0, 1, 0, 0, 0x41, 0x44]);
    expect(() => packDosAdl(exe, old, 'laa', text)).toThrow(/no tick rate/);
    old[9] = 60;
    expect(packDosAdl(exe, old, 'laa', text).length).toBeGreaterThan(exe.length);
  });

  it('adds the instrument bank after a ROL song and refuses one without a tick rate', () => {
    const text = { title: '', author: '' }, bank = new Uint8Array([9, 8, 7]);
    const rol = new Uint8Array(220);
    rol[2] = 4;
    expect(() => packDosAdl(exe, rol, 'rol', text, bank)).toThrow(/no tick rate/);
    rol[44] = 4;
    new DataView(rol.buffer).setFloat32(197, 120, true);
    const out = packDosAdl(exe, rol, 'rol', text, bank);
    expect([...out.subarray(out.length - 7)]).toEqual([3, 0, 0, 0, 9, 8, 7]);
    expect(out.subarray(out.length - 227, out.length - 7)).toEqual(rol);
    expect(() => packDosAdl(exe, rol, 'rol', text)).toThrow(/bank is missing/);
    expect(() => packDosAdl(exe, new Uint8Array(220), 'rol', text, bank)).toThrow(/Not a Visual Composer/);
  });

  it('takes only EDL files packed the way EdLib packs, for the second player', () => {
    const text = { title: '', author: '' };
    const edl = new Uint8Array(64);
    expect(() => packDosAdl(exe, edl, 'edl', text)).toThrow(/Not an EdLib/);
    edl[1] = 6;
    expect(packDosAdl(exe, edl, 'edl', text).length).toBeGreaterThan(exe.length);
    expect(['d00', 'laa', 'edl', 'rol'].map((e) => adlPlayerFile(e as 'edl'))).toEqual(['adlplay.exe', 'adlplay.exe', 'adlplay2.exe', 'adlplay2.exe']);
  });

  it('enables export by file name, because HSC and LDS have no signature', () => {
    const tune = new ArrayBuffer(8);
    for (const name of ['a.hsc', 'B.LDS', 'c.ld0', 'd.D00', 'e.cmf', 'f.LAA', 'g.edl', 'h.ROL']) expect(dosComExportAvailable(null, tune, name)).toBe(true);
    expect(dosComExportAvailable(null, tune, 'e.mid')).toBe(false);
    expect(dosComExportAvailable(null, null, 'a.hsc')).toBe(false);
  });
});
