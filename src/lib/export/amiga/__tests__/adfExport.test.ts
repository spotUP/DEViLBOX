import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { adfTemplateFor, adfSongName, patchAdfSlot, buildAdf, AdfExportError, type AdfManifest, type AdfTemplateEntry } from '../adfExport';

const SONGS = 'public/data/songs/';
const manifest = JSON.parse(readFileSync('public/amiga-adf/manifest.json', 'utf8')) as AdfManifest;
const tpl = (f: string) => Uint8Array.from(readFileSync(`public/amiga-adf/${f}`));
const song = (p: string) => Uint8Array.from(readFileSync(SONGS + p));

const CASES: Array<[string, string]> = [
  ['amigaklang/Virgill-mothership.mod', 'PTK-Prowiz'],
  ['ahx/amanda.ahx', 'AbyssHighestExperience'],
  ['future-composer-1.4/starglide1.fc', 'FutureComposer1.4'],
  ['jamcracker/freehand-spreadtro.jam', 'JamCracker'],
  ['digital-mugician/believe.dmu', 'Mugician'],
  ['digibooster/the day after.digi', 'DIGI-Booster'],
  ['suntronic/msx-cracktro 2.sun', 'SUN-Tronic'],
  ['custommade/the viking child crack.cm', 'CustomMade'],
  ['anders-oland/primemover_01.hot', 'Anders_0land'],
  ['ems/perception.ems', 'EMS-6'],
  ['ems/je taime.ems', 'EMS'],
  ['ems/ballade.song.ems', 'EMS'],
  ['octamed-mmd0/universal monsters - dracula.mmd0', 'MED'],
  ['octamed-mmd1/funky nightmare.mmd1', 'MED-A1200'],
  ['future-player/hybris.fp', 'FuturePlayer'],
  ['future-player/imploder_drums.fp', 'FuturePlayer'],
  ['mcmd/ep-trmonsterbusiness.mcmd', 'MCMD'],
  ['beathoven-synthesizer/beathoven_smallest.bss', 'BeathovenSynthesizer'],
  ['beathoven-synthesizer/tristar_cracktro.bss', 'BeathovenSynthesizer'],
  ['speedy-system/pauker_rap_2.ss', 'SpeedySystem'],
  ['aprosys/action.aps', 'AProSys'],
  ['art-and-magic/agony-level1.aam', 'ArtAndMagic'],
  ['art-and-magic/agony-level2.aam', 'ArtAndMagic'],
  ['sound-images/future basketball main.tw', 'SoundImages'],
  ['tronic/crystal.dp', 'Tronic'],
  ['tronic/locomotion.dp', 'Tronic'],
  ['amc/krymini title.amc', 'AM-Composer'],
  ['amc/krymini jingle 1.amc', 'AM-Composer'],
  ['riff-raff/riffraff_smallest.riff', 'RiffRaff'],
  ['riff-raff/sidewinder2.riff', 'RiffRaff'],
  ['hippel-coso/prehistoric_tale.hipc', 'JochenHippel-CoSo'],
  ['oktalyzer/les granges brulees.okta', 'Oktalyzer'],
  ['hippel-7v/ghostbattle_gameover.hip7', 'JochenHippel-7V'],
  ['hippel-7v/lethalxcess-intro.hip7', 'JochenHippel-7V'],
  ['sonic-arranger/almighty.sa', 'SonicArranger'],
  ['sonic-arranger/mega end.sa', 'SonicArranger'],
  ['delta-music-2/anthrox_intro.dm2', 'DeltaMusic2.0'],
  ['delta-music-2/asperity megademo 3.dm2', 'DeltaMusic2.0'],
  ['sidmon-1/anarchy.sid1', 'SIDMon1.0'],
  ['sidmon-1/myfunnymazea.sid', 'SIDMon1.0'],
];

describe('adf slot patcher', () => {
  it.each(CASES)('%s picks %s and patches only its module, length, title and scroll slots', async (path, name) => {
    const mod = song(path);
    expect(adfTemplateFor(mod, path)).toBe(name);
    const e = manifest.templates[name];
    const base = tpl(e.adf);
    const r = await buildAdf(mod, path.split('/').pop()!, manifest, async () => base);
    const { diskOffset, maxBytes } = e.moduleSlot;
    const lw = e.moduleLengthWord.diskOffset;
    expect(r.data.length).toBe(base.length);
    expect(new DataView(r.data.buffer).getUint32(lw, false)).toBe(mod.length);
    expect(Array.from(r.data.subarray(diskOffset, diskOffset + mod.length))).toEqual(Array.from(mod));
    expect(r.data.subarray(diskOffset + mod.length, diskOffset + maxBytes).every((b) => b === 0)).toBe(true);
    for (let i = 0; i < base.length; i++) {
      const inSlot = i >= diskOffset && i < diskOffset + maxBytes;
      const inLen = i >= lw && i < lw + 4;
      const inTitle = i >= e.titleSlot.diskOffset && i < e.titleSlot.diskOffset + e.titleSlot.bytes;
      const inScroll = e.scrollSlot !== undefined && i >= e.scrollSlot.diskOffset && i < e.scrollSlot.diskOffset + e.scrollSlot.bytes;
      if (!inSlot && !inLen && !inTitle && !inScroll && r.data[i] !== base[i]) throw new Error(`byte ${i} changed outside the slots`);
    }
    expect(r.filename.endsWith('.adf')).toBe(true);
  });

  it('writes the file name without extension, sanitized and space padded, at the manifest title slot', async () => {
    const e = manifest.templates['EMS'];
    const base = tpl(e.adf);
    const mod = song('ems/je taime.ems');
    const at = (n: string) => buildAdf(mod, n, manifest, async () => base).then((r) =>
      String.fromCharCode(...r.data.subarray(e.titleSlot.diskOffset, e.titleSlot.diskOffset + e.titleSlot.bytes)));
    expect(await at('je taime.ems')).toBe('je taime'.padEnd(e.titleSlot.bytes, ' '));
    expect(await at('caf\u00e9.ems')).toBe('caf?'.padEnd(e.titleSlot.bytes, ' '));
    expect(await at('x'.repeat(60) + '.ems')).toBe('x'.repeat(e.titleSlot.bytes));
  });

  it('writes the author (blank when empty) and the file name + format scroll fallback into their slots', async () => {
    const e = { ...manifest.templates['EMS'], authorSlot: { diskOffset: 300, bytes: 29 }, scrollSlot: { diskOffset: 400, bytes: 40 } };
    const m: AdfManifest = { templates: { EMS: e } };
    const base = tpl(e.adf);
    const run = (author?: string) => buildAdf(song('ems/je taime.ems'), 'je taime.ems', m, async () => base.slice(), undefined, author).then((r) => r.data);
    const a = await run('Some Author');
    expect(String.fromCharCode(...a.subarray(300, 329))).toBe('Some Author'.padEnd(29, ' '));
    expect(String.fromCharCode(...a.subarray(400, 400 + 13))).toBe('je taime  EMS');
    expect(a.subarray(400 + 13, 440).every((b) => b === 0)).toBe(true);
    expect((await run()).subarray(300, 329).every((b) => b === 0x20)).toBe(true);
  });

  it('every template records a 29 byte title slot inside the image, outside the module slot', () => {
    for (const [k, e] of Object.entries(manifest.templates)) {
      expect(e.titleSlot.bytes, k).toBe(29);
      const t = e.titleSlot.diskOffset;
      expect(t + 29 <= e.moduleSlot.diskOffset || t >= e.moduleSlot.diskOffset + e.moduleSlot.maxBytes, k).toBe(true);
    }
  });

  it('TFMX: writes the smpl companion into its own slot with its length word, and refuses a missing or oversize one', () => {
    const e = manifest.templates['TFMX-Pro'];
    const base = tpl(e.adf);
    const mdat = song('tfmx/mdat.turrican_bonus');
    expect(adfTemplateFor(mdat, 'mdat.turrican_bonus')).toBe('TFMX-Pro');
    const smpl = song('tfmx/smpl.turrican_bonus');
    const r = patchAdfSlot(base, e, mdat, smpl);
    const cs = e.companionSlot!, cl = e.companionLengthWord!.diskOffset;
    expect(new DataView(r.buffer).getUint32(cl, false)).toBe(smpl.length);
    expect(Array.from(r.subarray(cs.diskOffset, cs.diskOffset + smpl.length))).toEqual(Array.from(smpl));
    expect(() => patchAdfSlot(base, e, mdat)).toThrow(/companion/);
    expect(() => patchAdfSlot(base, e, mdat, new Uint8Array(cs.maxBytes + 1).fill(1))).toThrow(AdfExportError);
  });

  it('Maximum_Effect: routes MAX.* by name and writes SMP.set into the companion slot', () => {
    const e = manifest.templates['Maximum_Effect'];
    const mod = song('maximum-effect/MAX.DinosaurDetective jingle1');
    expect(adfTemplateFor(mod, 'MAX.DinosaurDetective jingle1')).toBe('Maximum_Effect');
    const smp = song('maximum-effect/SMP.set');
    const r = patchAdfSlot(tpl(e.adf), e, mod, smp);
    const cs = e.companionSlot!;
    expect(new DataView(r.buffer).getUint32(e.companionLengthWord!.diskOffset, false)).toBe(smp.length);
    expect(Array.from(r.subarray(cs.diskOffset, cs.diskOffset + smp.length))).toEqual(Array.from(smp));
  });

  it('Sound-FX: routes .sfx by name and tag, patches the slot', () => {
    const e = manifest.templates['Sound-FX'];
    const mod = song('soundfx/batdance.sfx');
    expect(adfTemplateFor(mod, 'batdance.sfx')).toBe('Sound-FX');
    expect(adfTemplateFor(mod, 'batdance.mod')).not.toBe('Sound-FX');
    const r = patchAdfSlot(tpl(e.adf), e, mod);
    expect(Array.from(r.subarray(e.moduleSlot.diskOffset, e.moduleSlot.diskOffset + mod.length))).toEqual(Array.from(mod));
  });

  it('SoundMaster: routes .sm by name and header, patches the slot', () => {
    const e = manifest.templates['SoundMaster'];
    const mod = song("sound-master/rackney'sisland 4.sm");
    expect(adfTemplateFor(mod, "rackney'sisland 4.sm")).toBe('SoundMaster');
    const r = patchAdfSlot(tpl(e.adf), e, mod);
    expect(Array.from(r.subarray(e.moduleSlot.diskOffset, e.moduleSlot.diskOffset + mod.length))).toEqual(Array.from(mod));
  });

  it.each([
    ['SoundMon2.0', 'bp-soundmon-2/aquarivs.bp'],
    ['InStereo', 'instereo!/fantasi8.is'],
    ['QuadraComposer', 'quadra-composer/synth_corn.emod'],
  ])('%s: routes by magic, patches the slot', (name, path) => {
    const e = manifest.templates[name];
    const mod = song(path);
    expect(adfTemplateFor(mod, path.split('/').pop())).toBe(name);
    const r = patchAdfSlot(tpl(e.adf), e, mod);
    expect(Array.from(r.subarray(e.moduleSlot.diskOffset, e.moduleSlot.diskOffset + mod.length))).toEqual(Array.from(mod));
  });

  it('names the export after the whole file for prefix-named files, strips the extension for suffix-named', async () => {
    expect(adfSongName('MAX.DinosaurDetective jingle1')).toBe('MAX.DinosaurDetective jingle1');
    expect(adfSongName('mdat.song')).toBe('mdat.song');
    expect(adfSongName('crystal.dp')).toBe('crystal');
    expect(adfSongName('song.mod')).toBe('song');
  });

  it('refuses a module larger than the slot, and does not modify the template', () => {
    const e = manifest.templates['AbyssHighestExperience'];
    const base = tpl(e.adf);
    const copy = base.slice();
    expect(() => patchAdfSlot(base, e, new Uint8Array(e.moduleSlot.maxBytes + 1).fill(1))).toThrow(AdfExportError);
    expect(() => patchAdfSlot(base, e, new Uint8Array(e.moduleSlot.maxBytes).fill(1))).not.toThrow();
    expect(base).toEqual(copy);
  });

  it('refuses a player whose chip memory need exceeds the machine', () => {
    const e = { ...manifest.templates['PTK-Prowiz'], chipArenaBytes: 600000 };
    expect(() => patchAdfSlot(tpl(e.adf), e, song('amigaklang/Virgill-mothership.mod'))).toThrow(/chip memory/);
  });

  it('refuses a format with no disk player', async () => {
    await expect(buildAdf(new Uint8Array(2000).fill(7), 'x.bin', manifest, async () => new Uint8Array())).rejects.toThrow(/No Amiga disk player/);
  });
});

describe('single-companion ExtLoad disks route by file name', () => {
  const bytes = new Uint8Array(2048);
  it.each([
    ['turtle-ready.adsc', 'AudioSculpture'],
    ['advantage tennis-intro.dum', 'Infogrames'],
    ['jpn.virocop-14', 'JasonPage'],
    ['dawnpatrol-sad.dat', 'PaulRobotham'],
    ['fiendish freddys - songs.kh', 'KrisHatlelid'],
  ])('%s -> %s', (file, name) => {
    expect(adfTemplateFor(bytes, file)).toBe(name);
    expect(manifest.templates[name].companionSlot).toBeDefined();
  });
  it('an AudioSculpture module with M.K. magic still takes the AudioSculpture disk', () => {
    const mk = new Uint8Array(2048); mk.set([0x4d, 0x2e, 0x4b, 0x2e], 1080);
    expect(adfTemplateFor(mk, 'turtle-ready.adsc')).toBe('AudioSculpture');
  });
  it('a Jesper Olsen song with its own replay code needs no WantedTeam.bin, a two-file song does', () => {
    const e: AdfTemplateEntry = { ...manifest.templates.KrisHatlelid, adf: 'JesperOlsen.adf' }, t = tpl(manifest.templates.KrisHatlelid.adf);
    const out = patchAdfSlot(t, e, new Uint8Array([0x60, 0, 3, 0x46]));
    expect(new DataView(out.buffer).getUint32(e.companionLengthWord!.diskOffset, false)).toBe(0);
    expect(() => patchAdfSlot(t, e, new Uint8Array([0, 6, 0, 3]))).toThrow(/companion/);
  });
  it('the companion lands in its slot', () => {
    const e = manifest.templates.KrisHatlelid, t = tpl(e.adf);
    const out = patchAdfSlot(t, e, new Uint8Array([1, 2, 3, 4]), new Uint8Array([9, 8, 7]));
    expect([...out.slice(e.companionSlot!.diskOffset, e.companionSlot!.diskOffset + 3)]).toEqual([9, 8, 7]);
  });
});

describe('modules with no magic test route by eagleplayer.conf names', () => {
  it.each([
    ['pumatracker/liquid kids - lv1a.puma', 'PumaTracker'],
    ['music-assembler/thanatos.ma', 'MusicAssembler'],
  ])('%s -> %s, by extension and by prefix', (p, name) => {
    const bytes = song(p);
    const file = p.split('/').pop()!;
    const ext = file.slice(file.lastIndexOf('.') + 1);
    expect(adfTemplateFor(bytes, file, manifest)).toBe(name);
    expect(adfTemplateFor(bytes, `${ext}.${file.slice(0, file.lastIndexOf('.'))}`, manifest)).toBe(name);
    expect(adfTemplateFor(bytes, file)).toBeNull();
  });

  it('ivanhoe - bonus.pap -> PierreAdane (template boots with audio DMA since 75e5a534e)', () => {
    expect(adfTemplateFor(song('pierre-adane-packer/Ivanhoe_ivanhoe - bonus.pap'), 'Ivanhoe_ivanhoe - bonus.pap', manifest)).toBe('PierreAdane');
  });
});

describe('templates for Dave Lowe New, Sound Player, Richard Joseph and SunTronic V1.3', () => {
  // SJS.* is Scott Johnston's own Sound Player ("SoundPlayer (c) 1991 by Scott Johnston" in the player), so the sjs prefix belongs to that disk.
  it.each([
    ['dave-lowe-new/m-bison.dln', null, 'DaveLoweNew'],
    ['scott-johnston/sjs.lemmings intro', 'scott-johnston/smp.lemmings intro', 'SoundPlayer'],
    ['richard-joseph/cannon fodder (intro).sng', 'richard-joseph/cannon fodder (intro).ins', 'RichardJoseph_Player'],
  ])('%s: module and companion fit the disk', async (p, comp, name) => {
    const m = song(p), c = comp ? song(comp) : undefined;
    const r = await buildAdf(m, p.split('/').pop()!, manifest, async (f) => tpl(f), c);
    const e = manifest.templates[name];
    expect(r.template).toBe(name);
    expect(Buffer.from(r.data.subarray(e.moduleSlot.diskOffset, e.moduleSlot.diskOffset + m.length)).equals(Buffer.from(m))).toBe(true);
    if (c) expect(Buffer.from(r.data.subarray(e.companionSlot!.diskOffset, e.companionSlot!.diskOffset + c.length)).equals(Buffer.from(c))).toBe(true);
  });
  it('a SunTronic V1.3 module takes its instr/ files in the file table', async () => {
    const files = ['n-chord.x', 'th-snare1', 'th-bais', 'rausch'].map((n) => ({ name: `instr/${n}`, data: song(`tsm/ballblazer/instr/${n}`) }));
    const r = await buildAdf(song('tsm/ballblazer/cust.ballblazer'), 'cust.ballblazer', manifest, async (f) => tpl(f), files);
    const t = manifest.templates['SunTronic-V1.3'].companionTable!;
    expect(r.template).toBe('SunTronic-V1.3');
    // n-chord.x lies in the folder, but the module does not name it, so its player never opens it.
    const name = (i: number) => Buffer.from(r.data.subarray(t.nameDiskOffset + i * t.nameBytes, t.nameDiskOffset + (i + 1) * t.nameBytes)).toString('latin1').replace(/\0.*$/s, '');
    expect([0, 1, 2, 3].map(name)).toEqual(['th-snare1', 'th-bais', 'rausch', '']);
  });
  // Other people's DeliTracker custom modules run on the same disk; none of them names a sample file.
  it.each(['tsm/paranoimia/cust.paranoimia', 'tsm/paranoimia 2/cust.paranoimia 2', 'tsm/pseudo oops.cus', 'delitracker-custom/neuromancer.cus',
    'tsm/kompo2/cust.kompo2'])('%s fits the disk without sample files', async (p) => {
    const m = song(p);
    const r = await buildAdf(m, p.split('/').pop()!, manifest, async (f) => tpl(f), []);
    const e = manifest.templates['SunTronic-V1.3'], t = e.companionTable!;
    expect(r.template).toBe('SunTronic-V1.3');
    expect(Buffer.from(r.data.subarray(e.moduleSlot.diskOffset, e.moduleSlot.diskOffset + m.length)).equals(Buffer.from(m))).toBe(true);
    expect(r.data.subarray(t.nameDiskOffset, t.nameDiskOffset + t.entries * t.nameBytes).every((b) => b === 0)).toBe(true);
  });
  it('takes only the instruments the song names from a folder that holds those of many songs', async () => {
    const many = Array.from({ length: 137 }, (_, i) => ({ name: `instr/other${i}.x`, data: new Uint8Array(2) }));
    expect((await buildAdf(song('suntronic/my-one.src'), 'my-one.src', manifest, async (f) => tpl(f), many)).template).toBe('SunTronic-V1.3');
  });
  it('a song that names sample files is refused without them, and a player file is no custom module', () => {
    const e = manifest.templates['SunTronic-V1.3'];
    expect(() => patchAdfSlot(tpl(e.adf), e, song('tsm/ballblazer/cust.ballblazer'), [])).toThrow(/companion files/);
    expect(adfTemplateFor(song('riff-raff/EaglePlayers/Riff Raff'), 'Riff Raff', manifest)).not.toBe('SunTronic-V1.3');
  });
  it('a SunTronic V1.3 disk holds no code of the stock song, which would play instead of the exported one', () => {
    const stock = Buffer.from(song('tsm/ballblazer/cust.ballblazer')), other = song('tsm/paranoimia/cust.paranoimia');
    const e = manifest.templates['SunTronic-V1.3'], t = Buffer.from(tpl(e.adf));
    const out = Buffer.from(patchAdfSlot(tpl(e.adf), e, other, [{ name: 'none', data: new Uint8Array(2) }]));
    const chunks: Buffer[] = [];
    for (let i = 0; i + 64 <= stock.length; i += 64) {
      const c = stock.subarray(i, i + 64);
      if (new Set(c).size > 24 && !Buffer.from(other).includes(c)) chunks.push(c);
    }
    expect(chunks.length).toBeGreaterThan(5);
    expect(chunks.filter((c) => !t.includes(c))).toHaveLength(0);
    expect(chunks.filter((c) => out.includes(c))).toHaveLength(0);
  });
});

describe('companion file table (Sonix: every .instr / .ss on one disk)', () => {
  // Synthetic template: module slot, a 64-byte companion slot, a 3-row table with 16-byte name slots.
  const entry: AdfTemplateEntry = {
    adf: 'Synthetic.adf', target: 'a500', cpu: '68000', chipArenaBytes: 0, memory: { CHIP_BASE: '0x0' },
    moduleSlot: { diskOffset: 0, maxBytes: 16 }, moduleLengthWord: { diskOffset: 16, bytes: 4, endian: 'big' },
    companionSlot: { diskOffset: 32, maxBytes: 64 }, companionLengthWord: { diskOffset: 104, bytes: 4, endian: 'big' },
    companionTable: { diskOffset: 96, entries: 3, entryBytes: 16, nameDiskOffset: 160, nameBytes: 16 },
    titleSlot: { diskOffset: 208, bytes: 8 },
  };
  const tplBytes = () => { const t = new Uint8Array(256).fill(0xee); const dv = new DataView(t.buffer); for (let i = 0; i < 3; i++) dv.setUint32(96 + i * 16, 0x1000 + i * 16); return t; };
  const files = [
    { name: 'Instruments/BassDrum.instr', data: new Uint8Array([1, 2, 3]) },
    { name: 'BassDrum.ss', data: new Uint8Array([4, 5, 6, 7]) },
  ];
  it('packs every file word-aligned, writes offset/length/song and the name per row, clears unused rows', () => {
    const out = patchAdfSlot(tplBytes(), entry, new Uint8Array([9]), files);
    const dv = new DataView(out.buffer);
    const row = (i: number) => [dv.getUint32(96 + i * 16), dv.getUint32(100 + i * 16), dv.getUint32(104 + i * 16), dv.getInt32(108 + i * 16)];
    expect(row(0)).toEqual([0x1000, 0, 3, -1]);
    expect(row(1)).toEqual([0x1010, 4, 4, -1]);
    expect(row(2)).toEqual([0x1020, 0, 0, -1]);
    expect([...out.slice(32, 40)]).toEqual([1, 2, 3, 0, 4, 5, 6, 7]);
    const name = (i: number) => new TextDecoder().decode(out.slice(160 + i * 16, 176 + i * 16)).replace(/\0+$/, '');
    expect([name(0), name(1), name(2)]).toEqual(['BassDrum.instr', 'BassDrum.ss', '']);
  });
  it('refuses too many files, too many bytes and a name that does not fit its slot', () => {
    const f = (name: string, n = 1) => ({ name, data: new Uint8Array(n).fill(1) });
    expect(() => patchAdfSlot(tplBytes(), entry, new Uint8Array([9]), [f('a'), f('b'), f('c'), f('d')])).toThrow(/room for 3/);
    expect(() => patchAdfSlot(tplBytes(), entry, new Uint8Array([9]), [f('a', 65)])).toThrow(/64 bytes/);
    expect(() => patchAdfSlot(tplBytes(), entry, new Uint8Array([9]), [f('a-name-of-16-chr')])).toThrow(/does not fit/);
    expect(() => patchAdfSlot(tplBytes(), entry, new Uint8Array([9]), [])).toThrow(/companion/);
  });
});

describe('the larger A1200 disk (Sonix, SunTronic V1.3)', () => {
  const smus = new Uint8Array([...new TextEncoder().encode('FORM'), 0, 0, 0, 4, ...new TextEncoder().encode('SMUS')]);
  const build = (m: Uint8Array, name: string, files: { name: string; data: Uint8Array }[]) => buildAdf(m, name, manifest, async (f) => tpl(f), files);
  const file = (n: number) => [{ name: 'a.ss', data: new Uint8Array(n).fill(1) }];
  it('is taken only when the module or its files do not fit the A500 disk', async () => {
    const e = manifest.templates.SonixMusicDriver;
    expect((await build(smus, 'x.smus', file(e.companionSlot!.maxBytes))).template).toBe('SonixMusicDriver');
    const big = await build(smus, 'x.smus', file(e.companionSlot!.maxBytes + 1));
    expect([big.template, big.machine]).toEqual(['SonixMusicDriver-A1200', 'Amiga 1200']);
    const long = new Uint8Array(e.moduleSlot.maxBytes + 1); long.set(smus);
    expect((await build(long, 'x.smus', file(2))).template).toBe('SonixMusicDriver-A1200');
    await expect(build(smus, 'x.smus', file(manifest.templates['SonixMusicDriver-A1200'].companionSlot!.maxBytes + 1))).rejects.toThrow(/room for/);
  });
  it('holds the custom modules that are larger than the A500 slot', async () => {
    for (const p of ['delitracker-custom/skyfox2.cus', 'delitracker-custom/bards tale.cus']) {
      expect((await build(song(p), p.split('/')[1], [])).template).toBe('SunTronic-V1.3-A1200');
    }
  });
});

describe('player heap guard (Sonix: 8192 B per synthesis instrument)', () => {
  const entry = manifest.templates.SonixMusicDriver;
  const synth = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `s${i}.instr`, data: new TextEncoder().encode('Synthesis' + '\0'.repeat(40)) }));
  it('stays silent when the synth voices fit the template heap', async () => {
    const { adfHeapWarnings } = await import('../adfExport');
    expect(entry.heapBytes).toBeDefined();
    expect(adfHeapWarnings(entry, synth(22))).toEqual([]);
  });
  it('warns when the synth block exceeds the larger arena (one block, never the two summed)', async () => {
    const { adfHeapWarnings } = await import('../adfExport');
    const n = Math.floor(Math.max(entry.heapBytes!.any, entry.heapBytes!.chipPool) / 8192) + 1;
    expect(adfHeapWarnings(entry, synth(n))[0]).toMatch(/synthesis instruments need .* Amiga 500/);
  });
});
