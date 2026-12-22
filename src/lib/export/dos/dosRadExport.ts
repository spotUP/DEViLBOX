/**
 * MS-DOS AdLib export: a player from tools/dos-rad-player with the song appended. RAD songs use Reality's RADPlayer
 * (public/dos/radplay.com), Adlib Tracker II songs a2mplay.exe, and HSC, LDS, D00, CMF and LAA songs adlplay.exe, EdLib work files
 * (EDL) and Visual Composer songs (ROL) adlplay2.exe, and twelve small tracker formats adlplay3.exe. The driver reads its tail: "DBXR", title\0, author\0, message\0, then the tune.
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

/** adlplay.exe, adlplay2.exe and adlplay3.exe play these AdPlug formats; HSC and LDS files carry no signature, so the file name decides. */
export type AdlTuneExt = 'hsc' | 'lds' | 'ld0' | 'd00' | 'cmf' | 'laa' | 'edl' | 'rol' | TrackerExt;

export function adlTuneExt(fileName: string | null | undefined): AdlTuneExt | null {
  const ext = /\.(hsc|lds|ld0|d00|cmf|laa|edl|rol|amd|xms|sa2|sat|dfm|cff|mad|bam|mkj|jbm|xsm|mtk|dmo)$/i.exec(fileName ?? '');
  return ext ? ext[1].toLowerCase() as AdlTuneExt : null;
}

/** The player program under public/dos for a format: one 64 KB code segment does not hold all players. */
export function adlPlayerFile(ext: AdlTuneExt): string {
  if (isTrackerExt(ext)) return 'adlplay3.exe';
  return ext === 'edl' || ext === 'rol' ? 'adlplay2.exe' : 'adlplay.exe';
}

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

/** AMusic keeps its signature after the 1062-byte header; the others start with theirs. MAD's tick rate is byte 187. */
function assertTracker(tune: Uint8Array, ext: TrackerExt): void {
  const at = ext === 'amd' || ext === 'xms' ? 1062 : 0;
  if (!TRACKER_SIGNATURES[ext].some((sig) => String.fromCharCode(...tune.subarray(at, at + sig.length)) === sig)) {
    throw new Error(`Not a playable ${ext.toUpperCase()} song.`);
  }
  if (ext === 'mad' && !tune[187]) throw new Error('This song has no tick rate, so it cannot play.');
}

/**
 * HSC-Tracker, LOUDNESS, EdLib, CMF, LucasArts, Visual Composer and small tracker songs: the player + tail + tune length + file
 * extension + the original bytes. A ROL song names its instruments only, so its instrument bank follows with its length.
 */
export function packDosAdl(driver: Uint8Array, tune: Uint8Array, ext: AdlTuneExt, text: DosComText, bank?: Uint8Array): Uint8Array {
  if (ext === 'd00') assertD00Rate(tune);
  if (ext === 'cmf') assertCmf(tune);
  if (ext === 'laa') assertLaa(tune);
  if (ext === 'edl') assertEdl(tune);
  if (isTrackerExt(ext)) assertTracker(tune, ext);
  if (ext === 'rol') {
    assertRol(tune);
    if (!bank) throw new Error('The Visual Composer instrument bank is missing.');
  }
  return packDosExe(driver, tune, [...ascii(ext, 3), 0], text, ext === 'rol' ? bank : undefined);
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

/** RAD, Adlib Tracker II and every format of adlTuneExt have a DOS player. */
export function dosComExportAvailable(radFileData: Uint8Array | null | undefined, adplugFileData?: ArrayBuffer | null, adplugFileName?: string | null): boolean {
  return !!radFileData || (!!adplugFileData && (isA2mTune(new Uint8Array(adplugFileData)) || !!adlTuneExt(adplugFileName)));
}

async function fetchDriver(name: string): Promise<Uint8Array> {
  const r = await fetch(`${import.meta.env.BASE_URL}dos/${name}`);
  if (!r.ok) throw new Error(`DOS player missing (${r.status}).`);
  return new Uint8Array(await r.arrayBuffer());
}

/** Returns the program bytes and its DOS extension (.COM for RAD, .EXE for the others). */
export async function exportDosCom(text: DosComText): Promise<{ data: Uint8Array; ext: 'COM' | 'EXE'; warning?: string }> {
  const { useFormatStore } = await import('@stores');
  const { radFileData, adplugFileData, adplugFileName } = useFormatStore.getState();
  if (radFileData) {
    const [{ liveTrackerSong }, { exportToRAD }, driver] = await Promise.all([
      import('@/lib/song/liveSong'),
      import('@lib/export/AdPlugExporter'),
      fetchDriver('radplay.com'),
    ]);
    return { data: packDosRad(driver, new Uint8Array(exportToRAD(liveTrackerSong())), text), ext: 'COM' };
  }
  const loaded = adplugFileData ? new Uint8Array(adplugFileData) : null;
  const adlExt = adlTuneExt(adplugFileName);
  if (loaded && adlExt && !isA2mTune(loaded)) {
    const [{ liveTrackerSong }, { gridIsEdited }, driver, bank] = await Promise.all([
      import('@/lib/song/liveSong'),
      import('@/lib/song/gridBaseline'),
      fetchDriver(adlPlayerFile(adlExt)),
      adlExt === 'rol' ? fetchDriver('standard.bnk') : undefined,
    ]);
    // shortcut: no writer exists for the adlplay formats, so the loaded bytes are used; use the writer here once there is one.
    const warning = gridIsEdited(liveTrackerSong().patterns) ? 'The program plays the song as loaded. Edits made in the pattern grid are not included.' : undefined;
    return { data: packDosAdl(driver, loaded, adlExt, text, bank), ext: 'EXE', warning };
  }
  if (!loaded || !isA2mTune(loaded)) throw new Error('DOS export needs a Reality AdLib Tracker, Adlib Tracker II, HSC-Tracker, LOUDNESS, EdLib, CMF, LucasArts, Visual Composer or other AdLib tracker song.');
  // The edited song when the writer supports the file version; otherwise the loaded bytes.
  const [{ liveTrackerSong }, { writeA2m, writableA2mVersion }] = await Promise.all([import('@/lib/song/liveSong'), import('@lib/export/A2mExporter')]);
  const tune = writableA2mVersion(adplugFileData ?? undefined) > 0 ? (await writeA2m(liveTrackerSong({ adplugFileData: adplugFileData ?? undefined }))).bytes : loaded;
  return { data: packDosA2m(await fetchDriver('a2mplay.exe'), tune, text), ext: 'EXE' };
}
