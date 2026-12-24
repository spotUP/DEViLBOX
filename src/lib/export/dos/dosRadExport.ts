/**
 * MS-DOS AdLib export: a player from tools/dos-rad-player with the song appended. RAD songs use Reality's RADPlayer
 * (public/dos/radplay.com), Adlib Tracker II songs a2mplay.exe, and HSC, LDS, D00, CMF and LAA songs adlplay.exe, EdLib work files
 * (EDL), Visual Composer songs (ROL) and id Software music (IMF, WLF) adlplay2.exe, twelve small tracker formats adlplay3.exe, and Ken Silverman (KSM), XAD and
 * AdLib Scream Tracker 3 songs adlplay4.exe. Beni Tracker, Master Tracker, Palladix, Ultima 6, DeFy AdLib Tracker, FM-Kingtracker, Herad and
 * Westwood songs use adlplay6.exe, and Pixel Painters (FMF, FTF), Sound Images Generation 2 (SIG) and Faust Music Creator (SNG) songs adlplay7.exe. EdLib songs with samples (D01) use adlplay8.exe, which plays the .s01 on a Sound Blaster. FM Tracker (FMT), Vibrants (VIB), Shadowlands (CAL),
 * Nick Jones (MUS) and AdLib Tracker (SNG) songs use adlplay9.exe. Sierra songs (SCI) use adlplay.exe. The driver reads its tail: "DBXR", title\0, author\0, message\0, then the tune.
 * Design: thoughts/shared/research/2026-12-12-rom-opl-dos-design.md.
 */
/** A .COM is one 64 KB segment; the driver keeps its stack at FFFCh, so leave it 4 KB. */
export const DOS_COM_MAX_BYTES = 0xF000 - 0x100;

export interface DosComText { title: string; author: string; message?: string }

/** Plain printable ASCII for the 80x25 text screen; the zero terminator must never appear inside a field. */
function ascii(s: string, max: number): number[] {
  const out: number[] = [];
  for (const ch of s) {
    if (out.length >= max) break;
    const c = ch.charCodeAt(0);
    out.push(c >= 0x20 && c < 0x7F ? c : 0x3F);
  }
  return out;
}

/** "DBXR", title\0, author\0, message\0: the text both drivers show (tools/dos-rad-player/dosglue.h readTail). */
export function dosTail(text: DosComText): number[] {
  return [
    ...ascii('DBXR', 4),
    ...ascii(text.title.toUpperCase(), 40), 0,
    ...ascii(text.author.toUpperCase(), 40), 0,
    ...ascii((text.message ?? '').toUpperCase(), 250), 0,
  ];
}

/** Reality AdLib Tracker v1 (OPL2) or v2 (OPL3): the two versions RADPlayer plays. */
export function assertRadTune(rad: Uint8Array): void {
  if (rad.length < 0x12 || String.fromCharCode(...rad.subarray(0, 16)) !== 'RAD by REALiTY!!') {
    throw new Error('Not a Reality AdLib Tracker tune.');
  }
  if (rad[0x10] !== 0x10 && rad[0x10] !== 0x21) throw new Error(`RAD version ${rad[0x10].toString(16)} is not supported.`);
}

const RAD_EOF_PAD = 16;

export function packDosRad(driver: Uint8Array, rad: Uint8Array, text: DosComText): Uint8Array {
  assertRadTune(rad);
  const tail = dosTail(text);
  // RADPlayer reads past the end of a truncated tune (backlash.rad's last note). DOS leaves memory past the .COM
  // image uninitialised, so append zeroes: the reference player sees zeroed memory there (same fix as the MSX ROM).
  const size = driver.length + tail.length + rad.length + RAD_EOF_PAD;
  if (size > DOS_COM_MAX_BYTES) throw new Error(`Song too large for a DOS .COM (${size} of ${DOS_COM_MAX_BYTES} bytes).`);
  const out = new Uint8Array(size);
  out.set(driver, 0);
  out.set(tail, driver.length);
  out.set(rad, driver.length + tail.length);
  return out;
}

/**
 * DOS loads the .EXE (player + song) into conventional memory; the unpacked song lives in extended memory (XMS, or
 * INT 15h when no HIMEM.SYS is loaded), so the file only has to fit well below 640 KB.
 */
export const DOS_EXE_MAX_BYTES = 256 * 1024;

/**
 * Adlib Tracker II: a2mplay.exe (AdPlug's a2m-v2, from AT2's own source; an MZ image with the .COM layout) + tail +
 * uint32 tune length + the original .a2m/.a2t bytes. The MZ size words are re-stamped to cover the appended song.
 */
export function isA2mTune(tune: Uint8Array | null | undefined): boolean {
  if (!tune) return false;
  const sig = String.fromCharCode(...tune.subarray(0, 15));
  return sig.startsWith('_A2module_') || sig.startsWith('_A2tiny_module_');
}

export function packDosA2m(driver: Uint8Array, tune: Uint8Array, text: DosComText): Uint8Array {
  if (!isA2mTune(tune)) throw new Error('Not an Adlib Tracker II song.');
  return packDosExe(driver, tune, [], text);
}

/** The formats of adlplay3.exe and how each song starts. DMO is encrypted from the first byte: the player checks it. */
const TRACKER_SIGNATURES = {
  amd: ['<o\xefQU\xeeRoR', 'MaDoKaN96'], xms: ['<o\xefQU\xeeRoR', 'MaDoKaN96'], sa2: ['SAdT'], sat: ['SAdT'], dfm: ['DFM\x1a'],
  cff: ['<CUD-FM-File>'], mad: ['MAD+'], bam: ['CBMF'], mkj: ['MKJamz'], jbm: ['\x02\x00'], xsm: ['ofTAZ!'], mtk: ['mpu401tr'], dmo: [''],
};
type TrackerExt = keyof typeof TRACKER_SIGNATURES;
const isTrackerExt = (ext: string): ext is TrackerExt => ext in TRACKER_SIGNATURES;

/** The formats of adlplay5.exe, and of adlplay6.exe (adl). */
const PLAYER5_EXTS = ['pis', 'mtr', 'plx', 'm', 'dtm', 'fmk', 'sdb', 'agd', 'sqx', 'hsq', 'ha2', 'adl'] as const;
type Player5Ext = typeof PLAYER5_EXTS[number];
const isPlayer5Ext = (ext: string): ext is Player5Ext => (PLAYER5_EXTS as readonly string[]).includes(ext);

/**
 * adlplay.exe to adlplay9.exe play these AdPlug formats; HSC, LDS and IMF files carry no signature, so the file name decides.
 *
 * Not in the list, so refused: RAW, RAC, DRO and SNGPlay .sng. They are recordings of register writes, and an export is
 * song data for a real driver, never a register stream.
 * The one exception is IMF / WLF (owner decision 2026-12-23): it holds register writes too, but it is the file the
 * original games stored on their disks and played with their own driver, so it goes on the disk unchanged. .adlib is the same music with a header that names the song and the game.
 */
export type AdlTuneExt = 'hsc' | 'lds' | 'ld0' | 'd00' | 'cmf' | 'laa' | 'edl' | 'rol' | 'imf' | 'wlf' | 'adlib' | 'sci' | 'ksm' | 'xad' | 's3m' | 'as3m' | 'fmf' | 'ftf' | 'sig' | 'lem' | 'sng' | 'd01' | 'fmt' | 'vib' | 'cal' | 'mus' | TrackerExt | Player5Ext;

export function adlTuneExt(fileName: string | null | undefined): AdlTuneExt | null {
  const ext = /\.(hsc|lds|ld0|d00|cmf|laa|edl|rol|imf|wlf|adlib|sci|ksm|xad|s3m|as3m|fmf|ftf|sig|lem|sng|d01|fmt|vib|cal|mus|amd|xms|sa2|sat|dfm|cff|mad|bam|mkj|jbm|xsm|mtk|dmo|pis|mtr|plx|m|dtm|fmk|sdb|agd|sqx|hsq|ha2|adl)$/i.exec(fileName ?? '');
  return ext ? ext[1].toLowerCase() as AdlTuneExt : null;
}

/** The player program under public/dos for a format: one 64 KB code segment does not hold all players. Two programs save .sng files, so that one needs the song. */
export function adlPlayerFile(ext: AdlTuneExt, tune?: Uint8Array): string {
  if (ext === 'fmt' || ext === 'vib' || ext === 'cal' || ext === 'mus' || (ext === 'sng' && tune && isAdlibTrackerSong(tune))) return 'adlplay9.exe';
  if (isTrackerExt(ext)) return 'adlplay3.exe';
  if (ext === 'adl') return 'adlplay6.exe';
  if (ext === 'fmf' || ext === 'ftf' || ext === 'sig' || ext === 'lem' || ext === 'sng') return 'adlplay7.exe';
  if (ext === 'd01') return 'adlplay8.exe';
  if (isPlayer5Ext(ext)) return 'adlplay5.exe';
  if (ext === 'ksm' || ext === 'xad' || ext === 's3m' || ext === 'as3m') return 'adlplay4.exe';
  return ext === 'edl' || ext === 'rol' || ext === 'imf' || ext === 'wlf' || ext === 'adlib' ? 'adlplay2.exe' : 'adlplay.exe';
}

/** One file with several tunes: the number of the one to play follows it. */
const playsOneOfSeveral = (ext: AdlTuneExt): boolean => ext === 'adl' || ext === 'sig' || ext === 'cal' || ext === 'mus';

/** The PC timer divides 1193182 Hz by at most 65536, so it cannot tick slower than this. */
const PIT_MIN_HZ = 1193182 / 65536;

/** D00 stores its tick rate in the header: byte 8 after the "JCH" signature, byte 1 in old files (version 0 is 70 Hz). */
function assertD00Rate(tune: Uint8Array): void {
  const signed = String.fromCharCode(...tune.subarray(0, 6)) === 'JCH\x26\x02\x66';
  const old = !signed ? 0 : tune[7] & 0x80 ? 0x6B : -1;
  const hz = old < 0 ? tune[8] : tune[old] === 0 ? 70 : tune[old + 1];
  if (!(hz >= PIT_MIN_HZ)) throw new Error(`This song ticks at ${hz ?? 0} Hz, slower than the PC timer can run.`);
}

/** Creative Music File ("CTMF", ticks per second at byte 12) or Macs Opera file ("A.H."). */
function assertCmf(tune: Uint8Array): void {
  const sig = String.fromCharCode(...tune.subarray(0, 4));
  if (sig === 'A.H.') return;
  if (sig !== 'CTMF' || tune.length < 0x24) throw new Error('Not a Creative Music File.');
  if (!(tune[12] | tune[13] << 8)) throw new Error('This song has no tick rate (0 ticks per second), so it cannot play.');
}

/**
 * LucasArts AdLib Audio, the two layouts AdPlug's MIDI player reads: "ADL" + a MIDI file, or the older one that starts
 * with its own file size and "AD". A tick division of zero would divide by zero in the player.
 */
function assertLaa(tune: Uint8Array): void {
  const old = tune.length > 0x98 && new DataView(tune.buffer, tune.byteOffset).getUint32(0, true) === tune.length
    && tune[4] === 0x41 && tune[5] === 0x44;
  if (!old && String.fromCharCode(...tune.subarray(0, 3)) !== 'ADL') throw new Error('Not a LucasArts AdLib song.');
  if (old && !tune[9]) throw new Error('This song has no tick rate, so it cannot play.');
}

/** An EdLib work file as EdLib packs it (PKWARE implode: a zero, then 4 to 6 dictionary bits). */
function assertEdl(tune: Uint8Array): void {
  if (tune.length < 8 || tune[0] !== 0 || !(tune[1] >= 4 && tune[1] <= 6)) throw new Error('Not an EdLib work file.');
}

/** Visual Composer song, version 0.4: ticks per beat at byte 44, tempo (float) at byte 197. */
function assertRol(tune: Uint8Array): void {
  const view = new DataView(tune.buffer, tune.byteOffset, tune.length);
  if (tune.length < 201 || view.getUint32(0, true) !== 0x40000) throw new Error('Not a Visual Composer song.');
  if (!view.getUint16(44, true) || !(view.getFloat32(197, true) > 0)) throw new Error('This song has no tick rate, so it cannot play.');
}

/**
 * id Software music, by the checks of AdPlug's loader (imf.cpp): four bytes per event (register, value, delay), all of
 * the file or as many bytes as its first word says. The last delay may be cut off. Imago Orpheus modules are .imf too.
 */
function assertImf(tune: Uint8Array): void {
  const view = new DataView(tune.buffer, tune.byteOffset, tune.length);
  let at = 0, wide = false;
  if (tune.length > 6 && String.fromCharCode(...tune.subarray(0, 6)) === 'ADLIB\x01') {
    at = tune.indexOf(0, tune.indexOf(0, 6) + 1) + 2; // track name, game name, one unknown byte
    wide = true;
  }
  const fail = () => { throw new Error('Not an id Software music file.'); };
  if (tune.length < at + 4) fail();
  let size = wide ? view.getUint32(at, true) : view.getUint16(at, true);
  if (size) at += wide ? 4 : 2;
  else { size = tune.length - at; if (size & 2) size += 2; }
  if (at + 4 > tune.length || size & 3 || (size > tune.length - at && size !== tune.length + 2 - at)) fail();
}

/** Sierra On-Line AdLib resource: 84h 00h. */
function assertSci(tune: Uint8Array): void {
  if (tune.length < 4 || tune[0] !== 0x84 || tune[1] !== 0) throw new Error('Not a Sierra AdLib song.');
}

/** Ken Silverman song: an 80-byte track table, the note count, then four bytes per note. */
function assertKsm(tune: Uint8Array): void {
  const notes = tune.length > 82 ? tune[80] | tune[81] << 8 : 0;
  if (!notes || tune.length < 82 + notes * 4) throw new Error('Not a Ken Silverman song.');
}

/** XAD container: "XAD!", and at byte 76 the number of one of the six player formats AdPlug holds. */
function assertXad(tune: Uint8Array): void {
  if (tune.length <= 80 || String.fromCharCode(...tune.subarray(0, 4)) !== 'XAD!') throw new Error('Not an XAD song.');
  const format = tune[76] | tune[77] << 8;
  if (format < 1 || format > 6) throw new Error(`XAD player format ${format} is not supported.`);
}

/** The type byte of every Scream Tracker 3 instrument (1 = sample, 2 and up = AdLib), or null when the file is not an S3M. */
function s3mInstrumentTypes(tune: Uint8Array): number[] | null {
  if (tune.length < 0x60 || tune[28] !== 0x1A || tune[29] !== 16 || String.fromCharCode(...tune.subarray(44, 48)) !== 'SCRM') return null;
  const word = (at: number) => tune[at] | tune[at + 1] << 8;
  return Array.from({ length: word(34) }, (_, i) => tune[word(0x60 + word(32) + i * 2) * 16] ?? 0);
}

const isAdlibS3m = (tune: Uint8Array): boolean => !!s3mInstrumentTypes(tune)?.some((type) => type >= 2);

function assertS3m(tune: Uint8Array): void {
  const types = s3mInstrumentTypes(tune);
  if (!types) throw new Error('The DOS player cannot read the header of this Scream Tracker 3 song.');
  if (!types.some((type) => type >= 2)) throw new Error('This Scream Tracker 3 song has no AdLib instruments.');
  if (types.includes(1)) throw new Error('This Scream Tracker 3 song also plays samples, and an AdLib card cannot play samples.');
  // AdPlug (s3m.cpp load) refuses the whole song when an AdLib instrument has no "SCRI" tag; the program would be silent.
  const word = (at: number) => tune[at] | tune[at + 1] << 8;
  types.forEach((type, i) => {
    const at = word(0x60 + word(32) + i * 2) * 16 + 76;
    if (type >= 2 && String.fromCharCode(...tune.subarray(at, at + 4)) !== 'SCRI') throw new Error(`Instrument ${i + 1} of this Scream Tracker 3 song has no AdLib instrument mark (SCRI), so the DOS player cannot load the song.`);
  });
  // The player's own tables: 256 orders, 99 instruments, 99 patterns.
  if ((tune[32] | tune[33] << 8) > 256 || types.length > 99 || (tune[36] | tune[37] << 8) > 99) throw new Error('This Scream Tracker 3 song has too many orders, instruments or patterns for the DOS player.');
}

/** The instrument file AdPlug opens beside a Sierra song: the first three letters of the song's name + "patch.003". */
export const sciPatchName = (fileName: string): string => `${fileName.replace(/^.*[\\/]/, '').slice(0, 3)}patch.003`;

/** Same match as the app's AdPlug (adplug_wasm.cpp iends_with): the game's own plain "patch.003" counts too. */
export const findsSciPatch = (patchName: string, name: string): boolean => /\.003$/i.test(name) && patchName.toLowerCase().endsWith(name.toLowerCase());

/** Two header bytes and two banks of 48 instruments of 28 bytes, two bytes between the banks. */
const SCI_PATCH_MIN_BYTES = 2 + 48 * 28 + 2 + 48 * 28;
const KSM_INSTS_BYTES = 256 * 33;

/** AMusic keeps its signature after the 1062-byte header; the others start with theirs. MAD's tick rate is byte 187. */
function assertTracker(tune: Uint8Array, ext: TrackerExt): void {
  const at = ext === 'amd' || ext === 'xms' ? 1062 : 0;
  if (!TRACKER_SIGNATURES[ext].some((sig) => String.fromCharCode(...tune.subarray(at, at + sig.length)) === sig)) {
    throw new Error(`Not a playable ${ext.toUpperCase()} song.`);
  }
  if (ext === 'mad' && !tune[187]) throw new Error('This song has no tick rate, so it cannot play.');
}

/** The checks of AdPlug's loaders for the adlplay5.exe and adlplay6.exe formats, so a song the program cannot load is refused here. */
function assertPlayer5(tune: Uint8Array, ext: Player5Ext): void {
  const starts = (sig: string) => String.fromCharCode(...tune.subarray(0, sig.length)) === sig;
  const word = (at: number) => tune[at] | tune[at + 1] << 8;
  const need = (ok: boolean, name: string) => { if (!ok) throw new Error(`Not a ${name} song.`); };
  switch (ext) {
    case 'pis': return need(tune.length > 0, 'Beni Tracker'); // the format has no signature
    case 'mtr': return need(starts('MTRAC ') || starts('MTRACK NC'), 'Master Tracker');
    case 'plx': return need(starts('PLX\0'), 'Palladix');
    case 'dtm': return need(starts('DeFy DTM ') && tune[12] === 0x10, 'DeFy AdLib Tracker');
    case 'fmk': return need(starts('FMK!') && tune[60] === 0xF4, 'FM-Kingtracker');
    // Unpacked size in four bytes, then LZW data whose first 9-bit code is 100h.
    case 'm': return need(tune.length >= 6 && word(2) === 0 && tune[4] === 0 && (tune[5] & 1) === 1 && word(0) > tune.length - 4, 'Ultima 6');
    case 'adl':
      if (tune[0] <= 1 && tune[1] !== 0xFF && tune[2] === 0) throw new Error('This is a Coktel Vision song. The DOS player plays only Westwood .adl songs.');
      return need(tune.length >= 720, 'Westwood');
    default: return need(tune.length >= 6 && tune.length <= 75775, 'Herad');
  }
}

/** Pixel Painters songs, by the layout checks of the replayer (ppf_cr.cpp fmfLayout and ftfLayout): the tables must fill the file exactly. */
function assertPixelPainters(tune: Uint8Array, ext: 'fmf' | 'ftf'): void {
  const word = (at: number) => tune[at] | tune[at + 1] << 8;
  const need = (ok: boolean) => { if (!ok) throw new Error(`Not a Pixel Painters ${ext.toUpperCase()} song.`); };
  if (ext === 'fmf') { // channel count, 17 bytes per channel, then each channel's byte length and events
    const channels = tune.length < 2 ? 0 : word(0);
    need(channels >= 1 && channels <= 9);
    let at = 2 + 17 * channels;
    for (let c = 0; c < channels; c++) {
      need(at + 2 <= tune.length && word(at) % 4 === 0 && (c > 0 || word(at) > 0));
      at += 2 + word(at);
    }
    return need(at === tune.length);
  }
  need(tune.length >= 0x24);
  const instruments = tune[0], channels = tune[1], ticks = word(2);
  need(instruments >= 1 && channels >= 1 && channels <= 9 && ticks >= 1);
  for (let c = 0; c < channels; c++) {
    const from = word(4 + 2 * c), to = c + 1 < channels ? word(6 + 2 * c) : tune.length;
    need(from >= 0x20 + 16 * instruments && from <= to && to <= tune.length && (to - from) % 4 === 0);
    let sum = 0;
    for (let at = from; at < to; at += 4) {
      need(tune[at + 2] < instruments);
      sum += tune[at + 3];
    }
    need(sum === ticks);
  }
}

/** Sound Images Generation 2, by the layout check of the replayer (sig_cr.cpp Sig::ok). */
function assertSig(tune: Uint8Array): void {
  const word = (at: number) => at + 1 < tune.length ? tune[at] | tune[at + 1] << 8 : 0xFFFF;
  const need = (ok: boolean) => { if (!ok) throw new Error('Not a Sound Images Generation 2 song.'); };
  need(tune.length >= 16 && word(0) + 1 === word(2) && word(2) >= 0x10E2 && word(2) - 0x10DE + 0x90 <= tune.length);
  const songs = tune[4], table = word(5) + 4;
  need(songs >= 1 && songs <= 64 && table + 2 * songs <= tune.length);
  for (let s = 0; s < songs; s++) {
    const at = word(table + 2 * s) + 4;
    need(at + 3 <= tune.length && tune[at + 2] <= 16 && at + 3 + 2 * tune[at + 2] <= tune.length);
    for (let t = 0; t < tune[at + 2]; t++) need(word(at + 3 + 2 * t) + 4 < tune.length);
  }
}

/** Sound Interface System (Xmas Lemmings), by the check of the replayer (lem_cr.cpp Lem::ok). Positions count from the driver's song area; the first order list follows the header. */
function assertLem(tune: Uint8Array): void {
  const need = (ok: boolean) => { if (!ok) throw new Error('Not a Sound Interface System song.'); };
  const tracks = tune[5];
  need(tune.length >= 16 && tune[0] === 0x1C && tune[1] === 0x52 && tune[4] !== 0 && tracks >= 1 && tracks <= 9 && 6 + 2 * tracks <= tune.length);
  const word = (at: number) => tune[at] | tune[at + 1] << 8;
  const base = 6 + 2 * tracks - word(6);
  const within = (at: number, room: number) => at + base >= 0 && at + base + room <= tune.length;
  need(within(word(2), 16));
  for (let t = 0; t < tracks; t++) need(within(word(6 + 2 * t), 2));
}

/** FM Tracker, by the check of the replayer (fmt_cr.cpp parse): the instrument records of six kinds, then the patterns with their lengths. */
function assertFmt(tune: Uint8Array): void {
  const need = (ok: boolean) => { if (!ok) throw new Error('Not an FM Tracker song.'); };
  const starts = (sig: string) => String.fromCharCode(...tune.subarray(0, sig.length)) === sig;
  need(tune.length >= 0xE0 && (starts('FMTRK\x1a \x1e \xa1 \xe1 \x5e') || starts('Sagitta FM Tracker File Copyright (C) 1993')));
  const version = tune[0x49];
  need(version >= 4 && version <= 8);
  let at = 0xE0;
  [12, 10, 5, 5, 5, version === 4 ? 4 : 5].forEach((size, kind) => { at += size * tune[0x42 + kind]; });
  need(at <= tune.length);
  for (let p = 0; p < tune[0x40]; p++) {
    need(at + 2 <= tune.length);
    at += 2 + (tune[at] | tune[at + 1] << 8);
    need(at <= tune.length);
  }
}

/** Vibrants, by the check of the replayer (vib_cr.cpp Vib::ok): a list of 1 to 9 voices whose data lies in the file. */
function assertVib(tune: Uint8Array): void {
  const need = (ok: boolean) => { if (!ok) throw new Error('Not a Vibrants song.'); };
  const size = tune.length, word = (at: number) => tune[at] | tune[at + 1] << 8;
  need(size >= 64 && size <= 65535);
  const list = word(5);
  need(list >= 7 && list + 10 <= size);
  let voices = 0;
  for (let at = list; at + 1 < size && word(at) > 0; at += 10) {
    need(at + 10 <= size && tune[at + 7] <= 8 && word(at) + VIB_VOICE_BYTES <= size && word(at + 2) < size && word(at + 4) < size && ++voices <= 9);
  }
  need(voices > 0);
}

/** Shadowlands, by the check of the replayer (cal_cr.cpp layout), and at least one sound that has channels: those are the tunes. */
function assertCal(tune: Uint8Array): void {
  const need = (ok: boolean) => { if (!ok) throw new Error('Not a Shadowlands song.'); };
  const sounds = tune[0x11B];
  need(tune.length >= 0x168 && tune.length <= 0x40000 && sounds >= 1 && sounds <= 32 && tune[0x118] <= 6);
  const patterns = Math.max(...tune.subarray(0x18, 0x18 + 127)) + 1, table = 0x158 + 16 * sounds;
  need(table + 2 * (patterns + 1) <= tune.length);
  const start = (k: number) => tune[table + 2 * k] | tune[table + 2 * k + 1] << 8;
  for (let k = 1; k <= patterns; k++) need(start(k) >= start(k - 1));
  need((start(patterns) - start(0)) * 16 + table + ((2 * patterns) & 0xFFF0) + 16 <= tune.length);
  let tunes = 0;
  for (let at = 0x158; at < table; at += 16) {
    if (!tune[at + 13]) continue;
    need(tune[at + 13] <= 6 && tune[at + 11] >= tune[at + 10]);
    tunes++;
  }
  need(tunes > 0);
}

/** Nick Jones' driver with its song in one file, by the checks of the app's player (nick_jones.cpp): the jump table, then the data header. Other programs use .mus too. */
function isNickJonesSong(tune: Uint8Array): boolean {
  const word = (at: number) => tune[at] | tune[at + 1] << 8, head = 0xD0D;
  return tune.length >= head + 12 && tune.length <= 0xFFFF
    && [0x367, 0x3EB, 0x423, 0x444, 0x465, 0x486, 0x3BD, 0x340].every((entry, i) => word(4 * i) === entry && word(4 * i + 2) === 0)
    && head + word(head + 10) === tune.length
    && [0, 2, 4, 6, 8].every((at) => word(head + at) < word(head + at + 2));
}

/** Other AdLib programs use .sng too: SNGPlay files are register recordings. */
const isFaustSong = (tune: Uint8Array): boolean => String.fromCharCode(...tune.subarray(0, 4)) === 'FMC!';

/** AdLib Tracker songs have no signature, only a fixed length (adtrack.cpp load). Their nine instruments are in a second file, <song>.ins. */
const isAdlibTrackerSong = (tune: Uint8Array): boolean => tune.length === 36000 && !isFaustSong(tune);
const ADLIB_TRACKER_INS_BYTES = 468;

const VIB_VOICE_BYTES = 0x5d;

const EDLIB_ID = [0x4A, 0x43, 0x48, 0x26, 0x02, 0x66];
const hasEdlibId = (bytes: Uint8Array): boolean => EDLIB_ID.every((b, i) => bytes[i] === b);
const D01_SAMPLES_MAX_BYTES = 0x10000;

/** The checks of Cd01Player::load (bbmp_players.cpp). The bank is the song number in one byte, then the .s01, which must fit one DMA page. */
function assertD01(tune: Uint8Array, bank: Uint8Array | undefined): void {
  if (tune.length < 0x77 || !hasEdlibId(tune) || tune[6] !== 0x80 || !tune[9]) throw new Error('Not an EdLib song with samples.');
  const samples = bank?.subarray(1);
  if (!samples || samples.length < 0x40 || !hasEdlibId(samples)) throw new Error('The sample file (.s01) of this EdLib song is missing.');
  if (samples.length > D01_SAMPLES_MAX_BYTES) throw new Error(`The sample file of this EdLib song is too large (${samples.length} of ${D01_SAMPLES_MAX_BYTES} bytes).`);
}

/**
 * HSC-Tracker, LOUDNESS, EdLib, CMF, LucasArts, Visual Composer, id Software and small tracker songs: the player + tail + tune length + file
 * extension + the original bytes. ROL, SCI and KSM songs only name or number their
 * instruments, so their instrument file follows with its length. An AdLib Tracker song is followed by its instruments. A Westwood, Sound Images, Shadowlands or Nick Jones file holds several tunes: the number of the one to play follows it.
 */
export function packDosAdl(driver: Uint8Array, tune: Uint8Array, ext: AdlTuneExt, text: DosComText, bank?: Uint8Array): Uint8Array {
  const adlibTracker = ext === 'sng' && isAdlibTrackerSong(tune);
  if (ext === 'd00') assertD00Rate(tune);
  if (ext === 'cmf') assertCmf(tune);
  if (ext === 'laa') assertLaa(tune);
  if (ext === 'edl') assertEdl(tune);
  if (ext === 'imf' || ext === 'wlf' || ext === 'adlib') assertImf(tune);
  if (ext === 'adlib' && tune[0] !== 0x41) throw new Error('Not an AdLib music file with a title header.');
  if (isTrackerExt(ext)) assertTracker(tune, ext);
  if (ext === 'rol') {
    assertRol(tune);
    if (!bank) throw new Error('The Visual Composer instrument bank is missing.');
  }
  if (ext === 'sci') {
    assertSci(tune);
    if (!bank) throw new Error('The Sierra instrument file patch.003 is missing.');
    if (bank.length < SCI_PATCH_MIN_BYTES) throw new Error(`The Sierra instrument file is too short (${bank.length} of ${SCI_PATCH_MIN_BYTES} bytes).`);
  }
  if (ext === 'ksm') {
    assertKsm(tune);
    if (bank?.length !== KSM_INSTS_BYTES) throw new Error('The Ken Silverman instrument file insts.dat is missing.');
  }
  if (isPlayer5Ext(ext)) assertPlayer5(tune, ext);
  if (playsOneOfSeveral(ext) && bank?.length !== 1) throw new Error('The number of the tune to play is missing.');
  if (ext === 'xad') assertXad(tune);
  if (ext === 's3m' || ext === 'as3m') assertS3m(tune);
  if (ext === 'fmf' || ext === 'ftf') assertPixelPainters(tune, ext);
  if (ext === 'sig') assertSig(tune);
  if (ext === 'lem') assertLem(tune);
  if (ext === 'd01') assertD01(tune, bank);
  if (ext === 'fmt') assertFmt(tune);
  if (ext === 'vib') assertVib(tune);
  if (ext === 'cal') assertCal(tune);
  if (ext === 'mus' && !isNickJonesSong(tune)) throw new Error('Not a Nick Jones song.');
  if (adlibTracker && bank?.length !== ADLIB_TRACKER_INS_BYTES) throw new Error('The instrument file (.ins) of this AdLib Tracker song is missing or damaged.');
  if (ext === 'sng' && !adlibTracker && !isFaustSong(tune)) throw new Error('Not a Faust Music Creator song.');
  // .as3m is a Scream Tracker 3 song under another name, and .adlib plays at the 700 Hz of a .wlf (imf.cpp getrate). The player reads the song 4 bytes on, so a one letter extension (Ultima 6 .m) is filled up with zeros.
  return packDosExe(driver, tune, ascii(ext === 'as3m' ? 's3m' : ext === 'adlib' ? 'wlf' : ext, 3).concat(0, 0, 0).slice(0, 4), text, ext === 'rol' || ext === 'sci' || ext === 'ksm' || playsOneOfSeveral(ext) || ext === 'd01' || adlibTracker ? bank : undefined);
}

function packDosExe(driver: Uint8Array, tune: Uint8Array, format: number[], text: DosComText, bank?: Uint8Array): Uint8Array {
  if (driver[0] !== 0x4D || driver[1] !== 0x5A) throw new Error('The DOS player is not an MZ executable.');
  const tail = dosTail(text);
  const size = driver.length + tail.length + 4 + format.length + tune.length + (bank ? 4 + bank.length : 0);
  if (size > DOS_EXE_MAX_BYTES) throw new Error(`Song too large for the DOS player (${size} of ${DOS_EXE_MAX_BYTES} bytes).`);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  out.set(driver, 0);
  out.set(tail, driver.length);
  view.setUint32(driver.length + tail.length, tune.length, true);
  out.set(format, driver.length + tail.length + 4);
  const tuneAt = driver.length + tail.length + 4 + format.length;
  out.set(tune, tuneAt);
  if (bank) {
    view.setUint32(tuneAt + tune.length, bank.length, true);
    out.set(bank, tuneAt + tune.length + 4);
  }
  view.setUint16(2, size % 512, true);
  view.setUint16(4, Math.ceil(size / 512), true);
  return out;
}

/** RAD, Adlib Tracker II and every format of adlTuneExt have a DOS player. A Scream Tracker 3 song plays on libopenmpt, so its bytes are there. */
export function dosComExportAvailable(radFileData: Uint8Array | null | undefined, adplugFileData?: ArrayBuffer | null, adplugFileName?: string | null, libopenmptFileData?: ArrayBuffer | null): boolean {
  if (radFileData || (libopenmptFileData && isAdlibS3m(new Uint8Array(libopenmptFileData)))) return true;
  if (!adplugFileData) return false;
  const tune = new Uint8Array(adplugFileData), ext = adlTuneExt(adplugFileName);
  if (isA2mTune(tune)) return true;
  if (ext === 'sng') return isFaustSong(tune) || isAdlibTrackerSong(tune);
  return ext === 'mus' ? isNickJonesSong(tune) : !!ext;
}

async function fetchDriver(name: string): Promise<Uint8Array> {
  const r = await fetch(`${import.meta.env.BASE_URL}dos/${name}`);
  if (!r.ok) throw new Error(`DOS player missing (${r.status}).`);
  return new Uint8Array(await r.arrayBuffer());
}

/** Returns the program bytes and its DOS extension (.COM for RAD, .EXE for the others). */
export async function exportDosCom(text: DosComText): Promise<{ data: Uint8Array; ext: 'COM' | 'EXE'; warning?: string }> {
  const { useFormatStore } = await import('@stores');
  const { radFileData, adplugFileData, adplugFileName, libopenmptFileData, uadeCompanionFiles, fileSubsongs } = useFormatStore.getState();
  if (radFileData) {
    const [{ liveTrackerSong }, { exportToRAD }, driver] = await Promise.all([
      import('@/lib/song/liveSong'),
      import('@lib/export/AdPlugExporter'),
      fetchDriver('radplay.com'),
    ]);
    return { data: packDosRad(driver, new Uint8Array(exportToRAD(liveTrackerSong())), text), ext: 'COM' };
  }
  const s3m = !adplugFileData && libopenmptFileData && isAdlibS3m(new Uint8Array(libopenmptFileData)) ? libopenmptFileData : null;
  const tuneBytes = adplugFileData ?? s3m;
  const loaded = tuneBytes ? new Uint8Array(tuneBytes) : null;
  const adlExt = s3m ? 's3m' : adlTuneExt(adplugFileName);
  if (loaded && adlExt && !isA2mTune(loaded)) {
    const patchName = sciPatchName(adplugFileName ?? '');
    const patch = [...uadeCompanionFiles ?? []].find(([name]) => findsSciPatch(patchName, name))?.[1];
    if (adlExt === 'sci' && !patch) throw new Error(`The instrument file ${patchName} of this Sierra song is not loaded. Open the song together with it, then export again.`);
    const beside = (from: RegExp, to: string, kind: string): Uint8Array => {
      const wanted = (adplugFileName ?? '').replace(/^.*[\\/]/, '').replace(from, to);
      const found = [...uadeCompanionFiles ?? []].find(([name]) => name.replace(/^.*[\\/]/, '').toLowerCase() === wanted.toLowerCase())?.[1];
      if (!found) throw new Error(`The ${kind.replace('%', wanted)} song is not loaded. Open the song together with it, then export again.`);
      return new Uint8Array(found);
    };
    const samples = adlExt === 'd01' ? beside(/\.d01$/i, '.s01', 'sample file % of this EdLib') : undefined;
    const instruments = adlExt === 'sng' && isAdlibTrackerSong(loaded) ? beside(/\.sng$/i, '.ins', 'instrument file % of this AdLib Tracker') : undefined;
    const [{ liveTrackerSong }, { gridIsEdited }, driver, bank] = await Promise.all([
      import('@/lib/song/liveSong'),
      import('@/lib/song/gridBaseline'),
      fetchDriver(adlPlayerFile(adlExt, loaded)),
      adlExt === 'rol' ? fetchDriver('standard.bnk') : adlExt === 'ksm' ? fetchDriver('insts.dat') : playsOneOfSeveral(adlExt) ? new Uint8Array([fileSubsongs?.current ?? 0]) : samples ? new Uint8Array([fileSubsongs?.current ?? 0, ...samples]) : instruments ?? (patch && new Uint8Array(patch)),
    ]);
    // shortcut: no writer exists for the adlplay formats, so the loaded bytes are used; use the writer here once there is one.
    const warning = gridIsEdited(liveTrackerSong().patterns) ? 'The program plays the song as loaded. Edits made in the pattern grid are not included.' : undefined;
    return { data: packDosAdl(driver, loaded, adlExt, text, bank), ext: 'EXE', warning };
  }
  if (!loaded || !isA2mTune(loaded)) throw new Error('DOS export needs a Reality AdLib Tracker, Adlib Tracker II, HSC-Tracker, LOUDNESS, EdLib, CMF, LucasArts, Visual Composer, id Software (IMF), Sierra, Ken Silverman, XAD, AdLib Scream Tracker 3, Beni Tracker, Master Tracker, Palladix, Ultima 6, DeFy AdLib Tracker, FM-Kingtracker, Herad, Westwood, Pixel Painters, Sound Images Generation 2, Faust Music Creator, FM Tracker, Vibrants, Shadowlands, Nick Jones, AdLib Tracker, EdLib with samples (D01) or other AdLib tracker song.');
  // The edited song when the writer supports the file version; otherwise the loaded bytes.
  const [{ liveTrackerSong }, { writeA2m, writableA2mVersion }] = await Promise.all([import('@/lib/song/liveSong'), import('@lib/export/A2mExporter')]);
  const tune = writableA2mVersion(adplugFileData ?? undefined) > 0 ? (await writeA2m(liveTrackerSong({ adplugFileData: adplugFileData ?? undefined }))).bytes : loaded;
  return { data: packDosA2m(await fetchDriver('a2mplay.exe'), tune, text), ext: 'EXE' };
}
