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

export function packDosRad(driver: Uint8Array, rad: Uint8Array, text: DosComText): Uint8Array {
  if (rad.length < 0x12 || String.fromCharCode(...rad.subarray(0, 16)) !== 'RAD by REALiTY!!') {
    throw new Error('Not a Reality AdLib Tracker tune.');
  }
  if (rad[0x10] !== 0x10 && rad[0x10] !== 0x21) throw new Error(`RAD version ${rad[0x10].toString(16)} is not supported.`);
  const tail = [
    ...ascii('DBXR', 4),
    ...ascii(text.title.toUpperCase(), 40), 0,
    ...ascii(text.author.toUpperCase(), 40), 0,
    ...ascii((text.message ?? '').toUpperCase(), 250), 0,
  ];
  const size = driver.length + tail.length + rad.length;
  if (size > DOS_COM_MAX_BYTES) throw new Error(`Song too large for a DOS .COM (${size} of ${DOS_COM_MAX_BYTES} bytes).`);
  const out = new Uint8Array(size);
  out.set(driver, 0);
  out.set(tail, driver.length);
  out.set(rad, driver.length + tail.length);
  return out;
}

/** Only RAD songs carry the tune bytes the driver plays. */
export function dosComExportAvailable(radFileData: Uint8Array | null | undefined): boolean {
  return !!radFileData;
}

export async function exportDosCom(text: DosComText): Promise<Uint8Array> {
  const [{ useFormatStore }, { liveTrackerSong }, { exportToRAD }, driver] = await Promise.all([
    import('@stores'),
    import('@/lib/song/liveSong'),
    import('@lib/export/AdPlugExporter'),
    fetch(`${import.meta.env.BASE_URL}dos/radplay.com`).then((r) => {
      if (!r.ok) throw new Error(`DOS player missing (${r.status}).`);
      return r.arrayBuffer();
    }),
  ]);
  if (!useFormatStore.getState().radFileData) throw new Error('DOS export needs a Reality AdLib Tracker song.');
  return packDosRad(new Uint8Array(driver), new Uint8Array(exportToRAD(liveTrackerSong())), text);
}
