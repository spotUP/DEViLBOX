import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { resolve } from 'path';
import { packDosRad, packDosA2m, packDosAdl, adlPlayerFile, adlTuneExt, dosComExportAvailable, exportDosCom, sciPatchName, findsSciPatch, DOS_COM_MAX_BYTES } from '../dosRadExport';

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

  it('sends each small tracker format to the third player, with its own signature only', () => {
    const text = { title: '', author: '' };
    const songs: Array<[Parameters<typeof adlPlayerFile>[0], string]> = [
      ['amd', 'AMusic/Loolarge/l_qwerty (insufficent speed).amd'],
      ['xms', 'AMusic XMS/_unknown/love anti polotion doom.xms'],
      ['sa2', 'Surprise! AdLib Tracker 2.0/Mildewy/polly.sa2'],
      ['sat', 'Surprise! AdLib Tracker/Burning Chrome/feet from within.sat'],
      ['dfm', 'Digital FM/_unknown/japanese wargames - koto.dfm'],
      ['cff', 'Boom Tracker/_unknown/sailor.cff'],
      ['mad', 'Mlat Adlib Tracker/Mem/member44.mad'],
      ['bam', "Bob's AdLib Music/_unknown/arieduet.bam"],
      ['mkj', 'MK-Jamz/_unknown/bach.mkj'],
      ['jbm', 'Johannes Bjerregard Module/Johannes Bjerregard/untitled.jbm'],
      ['xsm', 'Extra Simple Music/_unknown/fantasy1.xsm'],
      ['mtk', 'MPU-401 Trakker/Subz3ro/waswars.mtk'],
    ];
    const player = new Uint8Array(readFileSync(resolve(root, 'public/dos/adlplay3.exe')));
    for (const [ext, path] of songs) {
      const tune = new Uint8Array(readFileSync(resolve(root, 'public/data/songs/ad-lib', path)));
      expect(adlPlayerFile(ext), ext).toBe('adlplay3.exe');
      const out = packDosAdl(player, tune, ext, text);
      expect(out.subarray(out.length - tune.length), ext).toEqual(tune);
      expect(() => packDosAdl(player, new Uint8Array(2048), ext, text), ext).toThrow(/Not a playable/);
    }
    expect(adlPlayerFile('dmo')).toBe('adlplay3.exe');
  });

  it('sends the formats of the fifth player there, unchanged, and refuses other files with their endings', () => {
    const text = { title: '', author: '' };
    const songs: Array<[Parameters<typeof adlPlayerFile>[0], string]> = [
      ['pis', 'Beni Tracker/The Hardliner/cnnnball.pis'],
      ['mtr', 'Master Tracker/_unknown/title.mtr'],
      ['plx', 'Palladix/Jochen Hess/logical - 13310.plx'],
      ['m', 'Ultima 6/_unknown/stones.m'],
      ['dtm', 'DeFy AdLib Tracker/Hector/infopack track.dtm'],
      ['fmk', 'FM-Kingtracker/Sami Wilenius/stereo.fmk'],
      ['sdb', 'Herad Music System/Stephane Picq/dune - sietchm.sdb'],
      ['agd', 'Herad Music System/Stephane Picq/dune - bagdad.agd'],
      ['sqx', 'Herad Music System/Stephane Picq/kgb - machine.sqx'],
    ];
    const player = new Uint8Array(readFileSync(resolve(root, 'public/dos/adlplay5.exe')));
    for (const [ext, path] of songs) {
      const tune = new Uint8Array(readFileSync(resolve(root, 'public/data/songs/ad-lib', path)));
      expect(adlTuneExt(path), path).toBe(ext);
      expect(adlPlayerFile(ext), ext).toBe('adlplay5.exe');
      const out = packDosAdl(player, tune, ext, text);
      expect(out.subarray(out.length - tune.length), ext).toEqual(tune);
      // The player reads the song 8 bytes after the length: a one letter extension must still take 4 bytes.
      const head = out.subarray(out.length - tune.length - 8, out.length - tune.length);
      expect([...head], ext).toEqual([tune.length & 255, tune.length >> 8 & 255, tune.length >> 16, 0, ...[0, 1, 2, 3].map((i) => ext.charCodeAt(i) || 0)]);
      // Beni Tracker songs have no signature, and Herad songs only a size limit.
      if (ext === 'pis') continue;
      expect(() => packDosAdl(player, new Uint8Array(ext === 'sdb' || ext === 'agd' || ext === 'sqx' ? 5 : 2048), ext, text), ext).toThrow(/^Not a /);
    }
  });

  it('packs Pixel Painters songs for adlplay7.exe and refuses a damaged one', () => {
    const text = { title: '', author: '' };
    const player = new Uint8Array(readFileSync(resolve(root, 'public/dos/adlplay7.exe')));
    for (const ext of ['fmf', 'ftf'] as const) {
      const dir = resolve(root, `public/data/songs/ad-lib/Pixel Painters ${ext.toUpperCase()}/_unknown`);
      const songs = readdirSync(dir).filter((f) => f.endsWith(`.${ext}`));
      expect(songs.length).toBeGreaterThan(7);
      expect(adlPlayerFile(ext)).toBe('adlplay7.exe');
      for (const name of songs) {
        const tune = new Uint8Array(readFileSync(resolve(dir, name)));
        expect(adlTuneExt(name)).toBe(ext);
        const out = packDosAdl(player, tune, ext, text);
        expect(out.subarray(out.length - tune.length), name).toEqual(tune);
        expect(() => packDosAdl(player, tune.subarray(0, tune.length - 1), ext, text), name).toThrow(/^Not a Pixel Painters/);
      }
    }
  });

  it('packs .adlib, Sound Images, Xmas Lemmings and Faust Music Creator songs, and refuses other .sng files', () => {
    const text = { title: '', author: '' };
    const dir = resolve(root, 'public/data/songs/ad-lib');
    const all = readdirSync(dir, { recursive: true, encoding: 'utf8' });
    // Extension the player sees, program, bytes after the song, songs here.
    const cases = [['adlib', 'wlf', 'adlplay2.exe', 0, 38], ['sig', 'sig', 'adlplay7.exe', 5, 4], ['lem', 'lem', 'adlplay7.exe', 0, 3], ['sng', 'sng', 'adlplay7.exe', 0, 7]] as const;
    for (const [ext, seen, program, after, count] of cases) {
      const player = new Uint8Array(readFileSync(resolve(root, 'public/dos', program)));
      // loader.adlib gives an odd length: AdPlug refuses it, so the app does not play it either.
      const songs = all.filter((f) => f.endsWith(`.${ext}`) && !f.endsWith('loader.adlib') && (ext !== 'sng' || f.startsWith('Faust')));
      expect(songs).toHaveLength(count);
      expect(adlPlayerFile(ext)).toBe(program);
      for (const name of songs) {
        const tune = new Uint8Array(readFileSync(resolve(dir, name)));
        expect(adlTuneExt(name)).toBe(ext);
        expect(dosComExportAvailable(null, tune.buffer, name)).toBe(true);
        const out = packDosAdl(player, tune, ext, text, new Uint8Array([2])), end = out.length - after;
        expect(out.subarray(end - tune.length, end), name).toEqual(tune);
        expect(String.fromCharCode(...out.subarray(end - tune.length - 4, end - tune.length)), name).toBe(`${seen}\0`);
        if (after) expect([...out.subarray(end)]).toEqual([1, 0, 0, 0, 2]);
        expect(() => packDosAdl(player, tune.subarray(1), ext, text, new Uint8Array([2])), name).toThrow(/^Not a/);
      }
    }
    const loader = new Uint8Array(readFileSync(resolve(dir, all.find((f) => f.endsWith('loader.adlib'))!)));
    expect(() => packDosAdl(exe, loader, 'adlib', text)).toThrow(/Not an id Software/);
    const others = all.filter((f) => f.endsWith('.sng') && !f.startsWith('Faust') && !f.startsWith('AdLib Tracker/'));
    expect(others).toHaveLength(2);
    for (const name of others) expect(dosComExportAvailable(null, new Uint8Array(readFileSync(resolve(dir, name))).buffer, name)).toBe(false);
    expect(() => packDosAdl(exe, new Uint8Array(16), 'sng', text)).toThrow(/Not a Faust/);
  });

  it('packs an .as3m song as the Scream Tracker 3 song it is', () => {
    const text = { title: '', author: '' };
    const player = new Uint8Array(readFileSync(resolve(root, 'public/dos/adlplay4.exe')));
    const dir = resolve(root, 'public/data/songs/ad-lib/Screamtracker 3 AdLib');
    const songs = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.as3m'));
    expect(songs).toHaveLength(7);
    for (const name of songs) {
      const tune = new Uint8Array(readFileSync(resolve(dir, name)));
      const ext = adlTuneExt(name);
      expect(ext).toBe('as3m');
      expect(adlPlayerFile('as3m')).toBe('adlplay4.exe');
      const out = packDosAdl(player, tune, 'as3m', text);
      expect(String.fromCharCode(...out.subarray(out.length - tune.length - 4, out.length - tune.length)), name).toBe('s3m\0');
    }
  });

  it('puts the number of the open tune after a Westwood song, and refuses a Coktel Vision song', async () => {
    const { useFormatStore } = await import('@stores');
    const before = useFormatStore.getState();
    const adl = new Uint8Array(readFileSync(resolve(root, 'public/data/songs/ad-lib/ADL/Paul Mudra/eob2 - finale1.adl')));
    expect(adlPlayerFile('adl')).toBe('adlplay6.exe');
    vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(resolve(root, 'public/dos', String(url).split('/').pop()!.split('?')[0]))));
    useFormatStore.setState({ radFileData: null, adplugFileData: adl.slice().buffer, adplugFileName: 'eob2 - finale1.adl', uadeCompanionFiles: new Map(), fileSubsongs: { count: 9, current: 7, fileName: 'eob2 - finale1.adl' } });
    try {
      const { data } = await exportDosCom({ title: '', author: '' });
      expect([...data.subarray(-5)]).toEqual([1, 0, 0, 0, 7]);
      expect(data.subarray(data.length - 5 - adl.length, data.length - 5)).toEqual(adl);
    } finally {
      useFormatStore.setState(before, true);
      vi.unstubAllGlobals();
    }
    expect(() => packDosAdl(exe, adl, 'adl', { title: '', author: '' })).toThrow(/number of the tune/);
    expect(() => packDosAdl(exe, new Uint8Array(2048), 'adl', { title: '', author: '' }, new Uint8Array(1))).toThrow(/Coktel Vision/);
  });

  it('the export of a Sierra song loaded without its instrument file names that file', async () => {
    const { useFormatStore } = await import('@stores');
    const before = useFormatStore.getState();
    const sci = new Uint8Array(readFileSync(resolve(root, 'public/data/songs/ad-lib', 'Sierra/Ken Allen/Kings Quest 1/kq1 dance.sci')));
    useFormatStore.setState({ radFileData: null, adplugFileData: sci.buffer, adplugFileName: 'kq1 dance.sci', uadeCompanionFiles: new Map() });
    try {
      await expect(exportDosCom({ title: '', author: '' })).rejects.toThrow(/kq1patch\.003 of this Sierra song is not loaded/);
    } finally {
      useFormatStore.setState(before, true);
    }
  });

  it('puts an id Software song on the disk unchanged, and refuses an Imago Orpheus module named .imf', async () => {
    const songs = resolve(root, 'public/data/songs/ad-lib');
    const read = (path: string) => new Uint8Array(readFileSync(resolve(songs, path)));
    const text = { title: 'Ants', author: '' };
    const imf = read('Apogee/Bobby Prince/Bio Menace/antspant.imf');
    expect(adlPlayerFile('imf')).toBe('adlplay2.exe');
    expect(adlPlayerFile('wlf')).toBe('adlplay2.exe');

    const { useFormatStore } = await import('@stores');
    const before = useFormatStore.getState();
    vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(resolve(root, 'public/dos', String(url).split('/').pop()!.split('?')[0]))));
    useFormatStore.setState({ radFileData: null, adplugFileData: imf.slice().buffer, adplugFileName: 'antspant.imf', uadeCompanionFiles: new Map() });
    try {
      const { data, ext } = await exportDosCom(text);
      expect(ext).toBe('EXE');
      expect(data.subarray(data.length - imf.length)).toEqual(imf);
    } finally {
      useFormatStore.setState(before, true);
      vi.unstubAllGlobals();
    }

    // Every real song of the corpus passes: with and without a length word, and with the last delay cut off.
    const all = readdirSync(songs, { recursive: true, encoding: 'utf8' }).filter((f) => /\.imf$/i.test(f) && !f.endsWith('astaris.imf'));
    expect(all.length).toBeGreaterThan(200);
    const refused = all.filter((f) => { try { packDosAdl(exe, read(f), 'imf', text); return false; } catch { return true; } });
    expect(refused).toEqual([]);
    expect(() => packDosAdl(exe, read('astaris.imf'), 'imf', text)).toThrow(/Not an id Software music file/);
    expect(dosComExportAvailable(null, imf.buffer, 'song.raw')).toBe(false);
  });

  it('adds the instrument file after Sierra and Ken Silverman songs, and names a missing one', () => {
    const text = { title: '', author: '' };
    const adlib = (path: string) => new Uint8Array(readFileSync(resolve(root, 'public/data/songs/ad-lib', path)));
    const sierra = readdirSync(resolve(root, 'public/data/songs/ad-lib/Sierra'), { recursive: true, encoding: 'utf8' });
    const song = sierra.find((f) => /kq1[^/]*\.sci$/i.test(f))!, patch = adlib(`Sierra/${sierra.find((f) => /kq1patch\.003$/i.test(f))!}`);
    const sci = adlib(`Sierra/${song}`);
    const out = packDosAdl(exe, sci, 'sci', text, patch);
    expect(out.subarray(out.length - patch.length)).toEqual(patch);
    expect(out.subarray(out.length - patch.length - 4 - sci.length, out.length - patch.length - 4)).toEqual(sci);
    expect(() => packDosAdl(exe, sci, 'sci', text)).toThrow(/patch\.003 is missing/);
    expect(() => packDosAdl(exe, sci, 'sci', text, patch.subarray(0, 100))).toThrow(/too short/);
    expect(() => packDosAdl(exe, rad, 'sci', text, patch)).toThrow(/Not a Sierra/);
    expect(sciPatchName('Sierra/kq1song1.sci')).toBe('kq1patch.003');
    expect(['KQ1PATCH.003', 'patch.003', 'lb1patch.003', '3'].map((n) => findsSciPatch('kq1patch.003', n))).toEqual([true, true, false, false]);

    const insts = new Uint8Array(readFileSync(resolve(root, 'public/dos/insts.dat')));
    const ksm = new Uint8Array(86);
    expect(() => packDosAdl(exe, ksm, 'ksm', text, insts)).toThrow(/Not a Ken Silverman/);
    ksm[80] = 1;
    expect(packDosAdl(exe, ksm, 'ksm', text, insts).subarray(-insts.length)).toEqual(insts);
    expect(() => packDosAdl(exe, ksm, 'ksm', text)).toThrow(/insts\.dat is missing/);
    expect(['sci', 'ksm', 'xad', 's3m'].map((e) => adlPlayerFile(e as 'sci'))).toEqual(['adlplay.exe', 'adlplay4.exe', 'adlplay4.exe', 'adlplay4.exe']);
  });

  it('takes AdLib Scream Tracker 3 and XAD songs only, and refuses S3M samples', () => {
    const text = { title: '', author: '' };
    // One order, two instruments: headers at paragraphs 8 and 9.
    const s3m = (...types: number[]) => {
      const t = new Uint8Array(0xE0);
      t.set([0x1A, 16], 28); t.set([1, 0, 2, 0, 0, 0], 32); t.set([0x53, 0x43, 0x52, 0x4D], 44); t.set([8, 0, 9, 0], 0x61);
      types.forEach((type, i) => { t[0x80 + i * 16] = type; t.set([0x53, 0x43, 0x52, 0x49], 0x80 + i * 16 + 76); });
      return t;
    };
    expect(packDosAdl(exe, s3m(2, 0), 's3m', text).length).toBeGreaterThan(exe.length);
    expect(() => packDosAdl(exe, s3m(2, 1), 's3m', text)).toThrow(/cannot play samples/);
    expect(() => packDosAdl(exe, s3m(1, 1), 's3m', text)).toThrow(/no AdLib instruments/);
    const sampleMark = s3m(2, 0);
    sampleMark[0x80 + 79] = 0x53; // "SCRS": AdPlug loads nothing, so the program would be silent
    expect(() => packDosAdl(exe, sampleMark, 's3m', text)).toThrow(/Instrument 1 .*SCRI/);
    const badHeader = s3m(2, 0);
    badHeader[28] = 0x0A;
    expect(() => packDosAdl(exe, badHeader, 's3m', text)).toThrow(/cannot read the header/);
    expect(dosComExportAvailable(null, null, null, s3m(2, 0).buffer)).toBe(true);
    expect(dosComExportAvailable(null, null, null, s3m(1, 0).buffer)).toBe(false);
    const xad = new Uint8Array(100);
    expect(() => packDosAdl(exe, xad, 'xad', text)).toThrow(/Not an XAD/);
    xad.set([0x58, 0x41, 0x44, 0x21]);
    expect(() => packDosAdl(exe, xad, 'xad', text)).toThrow(/format 0 is not supported/);
    xad[76] = 6;
    expect(packDosAdl(exe, xad, 'xad', text).length).toBeGreaterThan(exe.length);
  });

  it('packs EdLib songs with samples together with their .s01 for adlplay8.exe, and names a missing one', async () => {
    const text = { title: '', author: '' };
    const dir = resolve(root, 'public/data/songs/ad-lib/EdLib D01/JCH');
    const player = new Uint8Array(readFileSync(resolve(root, 'public/dos', adlPlayerFile('d01'))));
    const read = (name: string) => new Uint8Array(readFileSync(resolve(dir, name)));
    expect(adlPlayerFile('d01')).toBe('adlplay8.exe');
    for (const name of ['crooner', 'gorgeous', 'the alibi']) {
      const tune = read(`${name}.d01`), samples = read(`${name}.s01`);
      const out = packDosAdl(player, tune, 'd01', text, new Uint8Array([0, ...samples]));
      const at = out.length - samples.length - 1;
      expect(out.subarray(at + 1)).toEqual(samples);
      expect(new DataView(out.buffer, out.byteOffset).getUint32(at - 4, true)).toBe(samples.length + 1);
      expect(out.subarray(at - 4 - tune.length, at - 4)).toEqual(tune);
    }
    const tune = read('crooner.d01'), samples = read('crooner.s01');
    expect(() => packDosAdl(player, tune, 'd01', text)).toThrow(/sample file .* is missing/);
    expect(() => packDosAdl(player, samples, 'd01', text, new Uint8Array([0, ...samples]))).toThrow(/Not an EdLib song/);
    const large = new Uint8Array(0x10002);
    large.set(samples, 1);
    expect(() => packDosAdl(player, tune, 'd01', text, large)).toThrow(/too large/);

    const { useFormatStore } = await import('@stores');
    vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(resolve(root, 'public/dos', String(url).split('/').pop()!.split('?')[0]))));
    const open = (files: Map<string, ArrayBuffer>) => useFormatStore.setState({ radFileData: null, adplugFileData: tune.slice().buffer, adplugFileName: 'crooner.d01', uadeCompanionFiles: files, fileSubsongs: null });
    try {
      open(new Map());
      await expect(exportDosCom(text)).rejects.toThrow(/crooner\.s01/);
      open(new Map([['JCH/CROONER.S01', samples.slice().buffer]]));
      const { data, ext } = await exportDosCom(text);
      expect(ext).toBe('EXE');
      expect(data.subarray(-samples.length)).toEqual(samples);
    } finally {
      vi.unstubAllGlobals();
      useFormatStore.setState({ adplugFileData: null, adplugFileName: null, uadeCompanionFiles: null });
    }
  });

  it('packs FM Tracker, Vibrants, Shadowlands and Nick Jones songs for adlplay9.exe', () => {
    const text = { title: '', author: '' };
    const dir = resolve(root, 'public/data/songs/ad-lib');
    const player = new Uint8Array(readFileSync(resolve(root, 'public/dos/adlplay9.exe')));
    // Folder, extension, bytes after the song (its length word and the number of the tune), songs here.
    const cases = [['FM Tracker', 'fmt', 0, 2], ['Vibrants', 'vib', 0, 1], ['Shadowlands', 'cal', 5, 1], ['MUS/Nick Jones', 'mus', 5, 1]] as const;
    for (const [folder, ext, after, count] of cases) {
      const songs = readdirSync(resolve(dir, folder), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith(`.${ext}`));
      expect(songs, ext).toHaveLength(count);
      expect(adlPlayerFile(ext)).toBe('adlplay9.exe');
      for (const name of songs) {
        const tune = new Uint8Array(readFileSync(resolve(dir, folder, name)));
        expect(adlTuneExt(name)).toBe(ext);
        expect(dosComExportAvailable(null, tune.slice().buffer, name)).toBe(true);
        const out = packDosAdl(player, tune, ext, text, new Uint8Array([2])), end = out.length - after;
        expect(out.subarray(end - tune.length, end), name).toEqual(tune);
        if (after) {
          expect([...out.subarray(end)]).toEqual([1, 0, 0, 0, 2]);
          expect(() => packDosAdl(player, tune, ext, text), name).toThrow(/number of the tune/);
        }
        expect(() => packDosAdl(player, tune.subarray(0, 0x300), ext, text, new Uint8Array([2])), name).toThrow(/^Not an? /);
      }
    }
    // Karl Morton's Music Format is .mus too, and has no DOS player.
    expect(dosComExportAvailable(null, new ArrayBuffer(8000), 'a.mus')).toBe(false);
  });

  it('packs an AdLib Tracker song together with its .ins, and names a missing one', async () => {
    const text = { title: '', author: '' };
    const read = (name: string) => new Uint8Array(readFileSync(resolve(root, 'public/data/songs/ad-lib/AdLib Tracker/DJ Tj', name)));
    const tune = read('song1.sng'), instruments = read('song1.ins');
    expect(adlPlayerFile('sng', tune)).toBe('adlplay9.exe');
    expect(dosComExportAvailable(null, tune.slice().buffer, 'song1.sng')).toBe(true);
    expect(() => packDosAdl(exe, tune, 'sng', text)).toThrow(/instrument file \(\.ins\)/);
    const { useFormatStore } = await import('@stores');
    const fetched: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(String(url).split('/').pop()!.split('?')[0]);
      return new Response(readFileSync(resolve(root, 'public/dos', fetched[fetched.length - 1])));
    });
    const open = (files: Map<string, ArrayBuffer>) => useFormatStore.setState({ radFileData: null, adplugFileData: tune.slice().buffer, adplugFileName: 'song1.sng', uadeCompanionFiles: files, fileSubsongs: null });
    try {
      open(new Map());
      await expect(exportDosCom(text)).rejects.toThrow(/song1\.ins/);
      open(new Map([['DJ Tj/SONG1.INS', instruments.slice().buffer]]));
      const { data } = await exportDosCom(text);
      expect(fetched).toEqual(['adlplay9.exe']);
      const at = data.length - instruments.length;
      expect(data.subarray(at)).toEqual(instruments);
      expect(data.subarray(at - 4 - tune.length, at - 4)).toEqual(tune);
    } finally {
      vi.unstubAllGlobals();
      useFormatStore.setState({ adplugFileData: null, adplugFileName: null, uadeCompanionFiles: null });
    }
  });

  it('enables export by file name, because HSC and LDS have no signature', () => {
    const tune = new ArrayBuffer(8);
    for (const name of ['a.hsc', 'B.LDS', 'c.ld0', 'd.D00', 'e.cmf', 'f.LAA', 'g.edl', 'h.ROL', 'i.amd', 'j.SA2', 'k.dmo', 'l.adl', 'stones.m', 'm.PLX']) expect(dosComExportAvailable(null, tune, name)).toBe(true);
    expect(dosComExportAvailable(null, tune, 'e.mid')).toBe(false);
    expect(dosComExportAvailable(null, null, 'a.hsc')).toBe(false);
  });
});
