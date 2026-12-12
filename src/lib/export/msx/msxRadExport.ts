/**
 * MSX Moonsound export: Reality's RADPlayer ported to C for Z80 (tools/msx-rad-player, built to
 * public/msx/radplay.bin) as a 48 KB plain cartridge ROM. The driver is the 0000-40FF part (code in page 0, "AB"
 * header at 4000h); the tail at 4100h is the DOS tail ("DBXR", title, author, message) and the .rad bytes,
 * padded with 00h: RADPlayer reads past the end of a truncated tune (backlash.rad's last note), and the reference
 * player sees zeroed memory there. Design: thoughts/shared/research/2026-12-12-rom-opl-msx-design.md.
 */
import { assertRadTune, dosTail, type DosComText } from '../dos/dosRadExport';

export const MSX_ROM_BYTES = 0xC000;
export const MSX_DRIVER_BYTES = 0x4100;

export function packMsxRad(driver: Uint8Array, rad: Uint8Array, text: DosComText): Uint8Array {
  assertRadTune(rad);
  if (driver.length !== MSX_DRIVER_BYTES || driver[0x4000] !== 0x41 || driver[0x4001] !== 0x42) {
    throw new Error('The MSX player is not a cartridge image.');
  }
  const tail = dosTail(text);
  const size = MSX_DRIVER_BYTES + tail.length + rad.length;
  if (size > MSX_ROM_BYTES) {
    throw new Error(`Song too large for a 48 KB MSX cartridge (${rad.length} bytes of tune, ${MSX_ROM_BYTES - MSX_DRIVER_BYTES - tail.length} fit).`);
  }
  const out = new Uint8Array(MSX_ROM_BYTES);
  out.set(driver, 0);
  out.set(tail, MSX_DRIVER_BYTES);
  out.set(rad, MSX_DRIVER_BYTES + tail.length);
  return out;
}

/** Only RAD songs carry the tune bytes the driver plays. */
export function msxRomExportAvailable(radFileData: Uint8Array | null | undefined): boolean {
  return !!radFileData;
}

export async function exportMsxRom(text: DosComText): Promise<Uint8Array> {
  const [{ useFormatStore }, { liveTrackerSong }, { exportToRAD }, driver] = await Promise.all([
    import('@stores'),
    import('@/lib/song/liveSong'),
    import('@lib/export/AdPlugExporter'),
    fetch(`${import.meta.env.BASE_URL}msx/radplay.bin`).then((r) => {
      if (!r.ok) throw new Error(`MSX player missing (${r.status}).`);
      return r.arrayBuffer();
    }),
  ]);
  if (!useFormatStore.getState().radFileData) throw new Error('MSX export needs a Reality AdLib Tracker song.');
  return packMsxRad(new Uint8Array(driver), new Uint8Array(exportToRAD(liveTrackerSong())), text);
}
