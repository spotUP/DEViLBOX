// Byte detection for SidMon 1.0 editor song saves (BugMon derivative), kept
// apart from SidMon1Parser so FormatRegistry's header sniff stays light.
const u32BE = (b: Uint8Array, o: number): number => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const SM1_ID = ' SID-MON BY R.v.VLIET  (c) 1988 ';
export const BM_PAT_START = 0x2950;

/** SidMon 1.0 / BugMon editor song save (raw dump, ID at 0, u32 file length at 0x20). */
export function isBugMonSave(buf: Uint8Array): boolean {
  if (buf.length < BM_PAT_START + 0x100 || (buf.length - BM_PAT_START) % 0x100 !== 0) return false;
  for (let k = 0; k < 32; k++) if (buf[k] !== SM1_ID.charCodeAt(k)) return false;
  return u32BE(buf, 0x20) === buf.length;
}

