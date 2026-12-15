/**
 * SNDH song -> Atari ST TOS program (.prg). The song data is the SNDH file itself, untouched: it already holds
 * its own 68000 driver (init at +0, exit at +4, play at +8). A small runner in front calls init with the
 * subtune and play at the rate of the SNDH timer tag; no conversion and no register capture.
 *
 * Why .prg and not a bootable .st floppy: Hatari runs a .prg directly (`hatari song.prg` autostarts it from
 * an emulated GEMDOS drive) and a real ST runs it from any floppy or hard disk by double-click, while a boot
 * floppy needs a boot sector loader and a FAT image for the same result.
 *
 * DEViLBOX shows SNDH as a read-only scope (nonEditableModes.ts): there are no grid edits to write, so the
 * export is the original SNDH data.
 */

/** Runner, assembled from sndhPrgStub.s with `vasmm68k_mot -m68000 -Fbin`. RATE word at 4, SUBTUNE word at 6. */
const STUB_HEX =
  '6000000e003200010000000000000000206f000422680018d3e8001c4fe91000' +
  '200f90882f002f082f3c004a00004e41487a00c03f3c00094e415c8f487a0022' +
  '3f3c00264e4e5c8f3f3c00074e41548f487a003a3f3c00264e4e5c8f42674e41' +
  '48e7fffe7000303aff9e610000924cdf7fff40e7007c070041faff9020b80114' +
  '41fa002621c8011446df4e7540e7007c070021faff76011446df48e7fffe6100' +
  '00624cdf7fff4e75487a000a40e72f3aff5a4e7548e7fffe41faff4e3010d07a' +
  'ff44b07c00c8652243faff444ad16616907c00c8308046fc25006100002a41fa' +
  'ff2e42106006303c00c830804cdf7fff4e731b45444556694c424f580000';
const STUB = Uint8Array.from(STUB_HEX.match(/../g) ?? [], (h) => parseInt(h, 16));
const RATE_AT = 4;
const SUBTUNE_AT = 6;
/**
 * Work memory reserved after the SNDH as the program's BSS (TOS clears it and places it right after the text).
 * SNDH has no tag for it, and drivers ripped from demos often keep buffers past the end of their file.
 */
export const SNDH_WORK_BSS = 64 * 1024;
/** The runner plays from the system 200 Hz Timer C: rates above it cannot be reached. */
export const MAX_RATE_HZ = 200;

export interface SndhInfo { timer: string; rateHz: number; subtunes: number; defaultSubtune: number }

/** Header tags (null-terminated strings between "SNDH" at 12 and "HDNS"). Throws on a file that is not SNDH. */
export function readSndhInfo(sndh: Uint8Array): SndhInfo {
  const text = String.fromCharCode(...sndh.subarray(0, Math.min(sndh.length, 4096)));
  if (text.startsWith('ICE!')) throw new Error('This SNDH file is ICE-packed; unpack it before export.');
  if (text.slice(12, 16) !== 'SNDH') throw new Error('Not an SNDH file (no SNDH header at offset 12).');
  const end = text.indexOf('HDNS', 16);
  const tags = text.slice(16, end < 0 ? text.length : end).split('\0');
  // No timer tag: the SNDH default, 50 Hz VBL.
  let timer = '!V'; let rateHz = 50; let subtunes = 1; let defaultSubtune = 1;
  for (const t of tags) {
    let m = /^(TA|TB|TC|TD|!V)(\d+)$/.exec(t);
    if (m) { timer = m[1]; rateHz = Number(m[2]); continue; }
    m = /^##(\d+)$/.exec(t);
    if (m) { subtunes = Number(m[1]); continue; }
    m = /^!#(\d+)$/.exec(t);
    if (m) defaultSubtune = Number(m[1]);
  }
  return { timer, rateHz, subtunes, defaultSubtune };
}

/** Why this SNDH cannot run on the runner, or null when it can. */
export function sndhPrgRefusal(info: SndhInfo): string | null {
  if (info.rateHz < 1 || info.rateHz > MAX_RATE_HZ) {
    return `The SNDH plays at ${info.rateHz} Hz (${info.timer}); the Atari ST runner drives play from the 200 Hz system timer and reaches 1 to ${MAX_RATE_HZ} Hz.`;
  }
  return null;
}

/** TOS .prg: 28-byte header, text = runner + SNDH, no data, SNDH_WORK_BSS of BSS, empty relocation table (all code is PC-relative). */
export function packSndhPrg(sndh: Uint8Array, subtune?: number): { prg: Uint8Array; info: SndhInfo } {
  const info = readSndhInfo(sndh);
  const refusal = sndhPrgRefusal(info);
  if (refusal) throw new Error(refusal);
  const tune = subtune ?? info.defaultSubtune;
  if (tune < 1 || tune > Math.max(1, info.subtunes)) throw new Error(`Subtune ${tune} is outside 1 to ${info.subtunes}.`);
  return { prg: packRunnerPrg(sndh, info.rateHz, tune), info };
}

/**
 * The runner in front of any driver laid out like SNDH (init +0 with d0 = `d0`, exit +4, play +8), played at
 * `rateHz`. Also used by Quartet PSG (quartetPrg.ts), whose song file is its own driver with an SNDH-shaped entry table.
 */
export function packRunnerPrg(driver: Uint8Array, rateHz: number, d0: number): Uint8Array {
  const textLen = STUB.length + driver.length + (driver.length & 1);
  const prg = new Uint8Array(28 + textLen + 4);
  const dv = new DataView(prg.buffer);
  dv.setUint16(0, 0x601a);
  dv.setUint32(2, textLen);
  prg.set(STUB, 28);
  dv.setUint16(28 + RATE_AT, rateHz);
  dv.setUint16(28 + SUBTUNE_AT, d0);
  prg.set(driver, 28 + STUB.length);
  dv.setUint32(10, SNDH_WORK_BSS); // ph_blen; ph_slen (14) stays 0, or TOS looks for the relocation table past the file
  // Header symbol length, flags and the relocation long stay 0.
  return prg;
}

/** An SNDH song is loaded. */
export function atariStPrgAvailable(sndhFileData: ArrayBuffer | null | undefined): boolean {
  return !!sndhFileData;
}

/** The loaded SNDH song (its current subtune) as an Atari ST program. */
export async function exportAtariStPrg(): Promise<{ prg: Uint8Array; info: SndhInfo; subtune: number }> {
  const { useFormatStore } = await import('@/stores/useFormatStore');
  const { sndhFileData, sndhSubtune } = useFormatStore.getState();
  if (!sndhFileData) throw new Error('No SNDH song is loaded.');
  const sndh = new Uint8Array(sndhFileData);
  const subtune = sndhSubtune ?? readSndhInfo(sndh).defaultSubtune;
  return { ...packSndhPrg(sndh, subtune), subtune };
}
