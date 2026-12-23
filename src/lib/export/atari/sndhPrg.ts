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

import { romScrollText } from '../romScrollText';
import { buildStScreen } from './stPlayerScreen';

/**
 * Runner, assembled from sndhPrgStub.s with `vasmm68k_mot -m68000 -Fbin`. Header words: RATE at 4, SUBTUNE at 6,
 * DATOFF (long) at 8, DATLEN (long) at 12, STRIP at 16, WRAP at 18. The driver starts right after the runner.
 */
const STUB_HEX =
  '6000007c00320001000000000000000000000008000000000000000000000000' +
  '0000000000000000000000000000000000000000000000000000000000000009' +
  '0012001b0024002d0036003f00490052005b0064006d0076007f008800000000' +
  '000000000000000000000000000000000000000000000000000000000000206f' +
  '000422680018d3e8001c4fe9100045faff8a248f200fd0baff7490882f002f08' +
  '2f3c004a00004e414fef000c47faff52d7faff56287aff64223aff52e2896004' +
  '38d3425b538164f8487a03b83f3c00094e415c8fa00a3f3c00044e4e548f41fa' +
  'ff4230803f3c00024e4e548f41faff302080426770ff2f002f003f3c00054e4e' +
  '4fef000c47faff5676003f3cffff3f033f3c00074e4e5c8f36c05243b67c0010' +
  '66e82f3afef63f3c00064e4e5c8f207afeee303c1f3f429851c8fffc227afedc' +
  '43e90070207afed8303c08bf7200b27c0500660441e8550020d9524151c8fff0' +
  '487a00783f3c00264e4e5c8f3f3c00254e4e548f487a00ac3f3c00264e4e5c8f' +
  '3f3c000b4e41548f4a4067e03f3c00074e41548f487a00703f3c00264e4e5c8f' +
  '487afeba3f3c00064e4e5c8f3f3afe7470ff2f002f003f3c00054e4e4fef000c' +
  '3f3c00254e4e548fa009487a02b93f3c00094e415c8f42674e4148e7fffe7000' +
  '303afe24610002a24cdf7fff40e7007c070041fafe2220b8011441fa023c21c8' +
  '011446df4e7540e7007c070021fafe08011446df48e7fffe610002724cdf7fff' +
  '4e7548e7fffe41fafe0e5250703208380001820a6602703cb0506208425041fa' +
  'fdf852507000303afdf080fc003c2a00c0bc0000ffff80fc0064484074036100' +
  '018e200548407406610001847e0040c6007c07001007500011c0880070001038' +
  '880046c6080000046702700fc07c000fd04047fafda8303300003207d24141fa' +
  'fd8434301000b04262065942b4406c0234003182100043fafd7245fafd743631' +
  '1000b4436d0c3382100035bc0020100060184a721000670653721000600c5343' +
  'b6426c023602338310003a311000670cba7c008663083a3c008660027af73807' +
  'e94cd87c0038287afd16d8c449ec68607c0030069045b07c0001632ebc426510' +
  '429442ac000442ac000842ac000c603470ff288042ac0004297cfffcfffc0008' +
  '297c00020000000c601a203cffff0000288029400004203cfffe000029400008' +
  '2940000c49ecff605246bc7c008866a25247be7c00036600fef641fafcbe3010' +
  '5240b07afc8e650270003080227afc8c43e92370287afc8849ec78003c3afc72' +
  '7e0732007a13244c3401e64a760016312000e18b16312001e18b163120023801' +
  'c87c0007e9abe08b3483504ad27c001051cdffd6025400ff026cff000098d2c6' +
  '49ec00a051cfffbc4cdf7fff4e75c0bc0000ffff80fc000a3600610652424840' +
  '3600227afc1a43e96e003802e24ce74cd2c43802c87c0001d2c4247afbfe45ea' +
  '0020e74bd4c378071292135a000443e900a051ccfff44e75487a000a40e72f3a' +
  'fbd64e7548e7fffe41fafbca3010d07afbb4b07c00c8652243fafc224ad16616' +
  '907c00c8308046fc25006100002441fafc0c42106006303c00c830804cdf7fff' +
  '4e731b66001b6500';
const STUB = Uint8Array.from(STUB_HEX.match(/../g) ?? [], (h) => parseInt(h, 16));
const RATE_AT = 4;
const SUBTUNE_AT = 6;
const DATOFF_AT = 8;
const DATLEN_AT = 12;
const STRIP_AT = 16;
const WRAP_AT = 18;
/** Runner length: the driver's init / exit / play entries sit at RUNNER_LENGTH + 0 / 4 / 8 of the text. */
export const RUNNER_LENGTH = STUB.length;
/** The runner's first long (its `bra.w main`), to find the program's TEXT in an emulator trace. */
export const RUNNER_FIRST_LONG = new DataView(STUB.buffer).getUint32(0);
/**
 * Work memory reserved after the SNDH as the program's BSS (TOS clears it and places it right after the text).
 * SNDH has no tag for it, and drivers ripped from demos often keep buffers past the end of their file.
 */
export const SNDH_WORK_BSS = 64 * 1024;
/** The runner plays from the system 200 Hz Timer C: rates above it cannot be reached. */
export const MAX_RATE_HZ = 200;

export interface SndhInfo { timer: string; rateHz: number; subtunes: number; defaultSubtune: number; title: string; author: string; year: string }

/** Header tags (null-terminated strings between "SNDH" at 12 and "HDNS"). Throws on a file that is not SNDH. */
export function readSndhInfo(sndh: Uint8Array): SndhInfo {
  const text = String.fromCharCode(...sndh.subarray(0, Math.min(sndh.length, 4096)));
  if (text.startsWith('ICE!')) throw new Error('This SNDH file is ICE-packed; unpack it before export.');
  if (text.slice(12, 16) !== 'SNDH') throw new Error('Not an SNDH file (no SNDH header at offset 12).');
  const end = text.indexOf('HDNS', 16);
  const tags = text.slice(16, end < 0 ? text.length : end).split('\0');
  // No timer tag: the SNDH default, 50 Hz VBL.
  let timer = '!V'; let rateHz = 50; let subtunes = 1; let defaultSubtune = 1;
  let title = ''; let author = ''; let year = '';
  for (const t of tags) {
    let m = /^(TA|TB|TC|TD|!V)(\d+)$/.exec(t);
    if (m) { timer = m[1]; rateHz = Number(m[2]); continue; }
    m = /^##(\d+)$/.exec(t);
    if (m) { subtunes = Number(m[1]); continue; }
    m = /^!#(\d+)$/.exec(t);
    if (m) { defaultSubtune = Number(m[1]); continue; }
    if (t.startsWith('TITL')) title = t.slice(4).trim();
    else if (t.startsWith('COMM')) author = t.slice(4).trim();
    else if (t.startsWith('YEAR')) year = t.slice(4).trim();
  }
  return { timer, rateHz, subtunes, defaultSubtune, title, author, year };
}

/** Why this SNDH cannot run on the runner, or null when it can. */
export function sndhPrgRefusal(info: Pick<SndhInfo, 'timer' | 'rateHz'>): string | null {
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
  return { prg: packRunnerPrg(sndh, info.rateHz, tune, { title: info.title, author: info.author, year: info.year, song: tune, songs: Math.max(1, info.subtunes) }), info };
}

/** What the player screen shows; the scroller is built from it plus the export dialog's scroll text. */
export interface RunnerScreenMeta { title?: string; author?: string; year?: string; song?: number; songs?: number }

/**
 * The runner in front of any driver laid out like SNDH (init +0 with d0 = `d0`, exit +4, play +8), played at
 * `rateHz`. Also used by Quartet PSG (quartetPrg.ts), whose song file is its own driver with an SNDH-shaped entry table.
 * Text = runner + driver + player screen data (stPlayerScreen.ts); the runner moves the screen data past its stack
 * before driver init, since drivers keep buffers past the end of their file.
 * `relocs`: driver offsets (even, ascending) of longs that hold a driver-relative address; they go into the GEMDOS
 * relocation table, so TOS adds the load address. Empty for position-independent drivers.
 */
export function packRunnerPrg(driver: Uint8Array, rateHz: number, d0: number, meta: RunnerScreenMeta = {}, relocs: readonly number[] = []): Uint8Array {
  const title = meta.title ?? '';
  const author = meta.author ?? '';
  const message = romScrollText([title, author, meta.year ?? ''].filter(Boolean).join(' - ')) + '   ***   ';
  const screen = buildStScreen({ title, author, song: meta.song ?? 1, songs: meta.songs ?? 1, message });
  const datOff = STUB.length + driver.length + (driver.length & 1);
  const textLen = datOff + screen.data.length;
  const fixups = gemdosFixups(relocs.map((o) => STUB.length + o));
  const prg = new Uint8Array(28 + textLen + fixups.length);
  const dv = new DataView(prg.buffer);
  dv.setUint16(0, 0x601a);
  dv.setUint32(2, textLen);
  prg.set(STUB, 28);
  dv.setUint16(28 + RATE_AT, rateHz);
  dv.setUint16(28 + SUBTUNE_AT, d0);
  dv.setUint32(28 + DATOFF_AT, datOff);
  dv.setUint32(28 + DATLEN_AT, screen.data.length);
  dv.setUint16(28 + STRIP_AT, screen.stripLen);
  dv.setUint16(28 + WRAP_AT, screen.wrapPx);
  prg.set(driver, 28 + STUB.length);
  prg.set(screen.data, 28 + datOff);
  dv.setUint32(10, SNDH_WORK_BSS); // ph_blen; ph_slen (14) stays 0, or TOS looks for the relocation table past the file
  for (const o of relocs) {
    const at = 28 + STUB.length + o;
    dv.setUint32(at, dv.getUint32(at) + STUB.length);
  }
  prg.set(fixups, 28 + textLen);
  // Header symbol length and flags stay 0.
  return prg;
}

/** GEMDOS relocation table: the first fixup's text offset as a long, then byte steps (1 = 254 further, no fixup), 0 ends it. */
function gemdosFixups(offsets: readonly number[]): Uint8Array {
  if (offsets.length === 0) return new Uint8Array(4);
  const first = offsets[0];
  const out = [first >>> 24, (first >> 16) & 0xff, (first >> 8) & 0xff, first & 0xff];
  for (let i = 1; i < offsets.length; i++) {
    let step = offsets[i] - offsets[i - 1];
    if (step <= 0 || step & 1) throw new Error('Relocations must be ascending and even.');
    for (; step > 254; step -= 254) out.push(1);
    out.push(step);
  }
  out.push(0);
  return new Uint8Array(out);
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
