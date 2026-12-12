/**
 * MS-DOS AdLib export: Reality's RADPlayer (tools/dos-rad-player, built to public/dos/radplay.com) with the
 * song's .rad bytes appended. The driver reads its tail: "DBXR", title\0, author\0, message\0, then the tune.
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
  if (driver[0] !== 0x4D || driver[1] !== 0x5A) throw new Error('The A2M DOS player is not an MZ executable.');
  const tail = dosTail(text);
  const size = driver.length + tail.length + 4 + tune.length;
  if (size > DOS_EXE_MAX_BYTES) throw new Error(`Song too large for the DOS player (${size} of ${DOS_EXE_MAX_BYTES} bytes).`);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  out.set(driver, 0);
  out.set(tail, driver.length);
  view.setUint32(driver.length + tail.length, tune.length, true);
  out.set(tune, driver.length + tail.length + 4);
  view.setUint16(2, size % 512, true);
  view.setUint16(4, Math.ceil(size / 512), true);
  return out;
}

/** RAD songs (re-exported from the grid) and Adlib Tracker II songs (original bytes) have a DOS player. */
export function dosComExportAvailable(radFileData: Uint8Array | null | undefined, adplugFileData?: ArrayBuffer | null): boolean {
  return !!radFileData || isA2mTune(adplugFileData ? new Uint8Array(adplugFileData) : null);
}

async function fetchDriver(name: string): Promise<Uint8Array> {
  const r = await fetch(`${import.meta.env.BASE_URL}dos/${name}`);
  if (!r.ok) throw new Error(`DOS player missing (${r.status}).`);
  return new Uint8Array(await r.arrayBuffer());
}

/** Returns the program bytes and its DOS extension (.COM for RAD, .EXE for Adlib Tracker II). */
export async function exportDosCom(text: DosComText): Promise<{ data: Uint8Array; ext: 'COM' | 'EXE' }> {
  const { useFormatStore } = await import('@stores');
  const { radFileData, adplugFileData } = useFormatStore.getState();
  if (radFileData) {
    const [{ liveTrackerSong }, { exportToRAD }, driver] = await Promise.all([
      import('@/lib/song/liveSong'),
      import('@lib/export/AdPlugExporter'),
      fetchDriver('radplay.com'),
    ]);
    return { data: packDosRad(driver, new Uint8Array(exportToRAD(liveTrackerSong())), text), ext: 'COM' };
  }
  const loaded = adplugFileData ? new Uint8Array(adplugFileData) : null;
  if (!loaded || !isA2mTune(loaded)) throw new Error('DOS export needs a Reality AdLib Tracker or Adlib Tracker II song.');
  // The edited song when the writer supports the file version; otherwise the loaded bytes.
  const [{ liveTrackerSong }, { writeA2m, writableA2mVersion }] = await Promise.all([import('@/lib/song/liveSong'), import('@lib/export/A2mExporter')]);
  const tune = writableA2mVersion(adplugFileData ?? undefined) > 0 ? (await writeA2m(liveTrackerSong({ adplugFileData: adplugFileData ?? undefined }))).bytes : loaded;
  return { data: packDosA2m(await fetchDriver('a2mplay.exe'), tune, text), ext: 'EXE' };
}
