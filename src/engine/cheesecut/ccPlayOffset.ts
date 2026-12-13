/**
 * CheeseCutter play-from-offset, byte for byte as the original editor does it
 * (third-party/cheesecutter-src/src/audio/player.d initPlayOffset, ct/base.d enum Offsets).
 *
 * The player keeps a table of 16-bit little-endian words at $0FA0, one per enum Offsets entry, pointing at its
 * variables. Starting at track-list position t[v] and sequence row s[v] per voice:
 *   before init: point each voice's track-list read pointer at offsets[TrackN] + t[v] * 2
 *     (version >= 6: low bytes to TRACKLO+0..2, high bytes to TRACKLO+3..5, Songsets words keep the list starts;
 *      older players: Songsets+0/2/4 words take the offset pointer itself)
 *   after init:  NEWSEQ+v = s[v] * 4 + 1
 */

const OFFSETS_TABLE = 0x0fa0;
const OFF_SONGSETS = 3;
const OFF_TRACK1 = 19;
const OFF_TRACKLO = 27;
const OFF_NEWSEQ = 38;

export interface CCByteWrite { addr: number; value: number }

export interface CCPlayOffsetWrites {
  /** Written into the image before the player's init call. */
  beforeInit: CCByteWrite[];
  /** Written into engine RAM after init, before the first frame. */
  afterInit: CCByteWrite[];
}

function word(mem: Uint8Array, addr: number): number {
  return mem[addr] | (mem[addr + 1] << 8);
}

/** Byte writes that make the player start at track positions trk[0..2] and sequence rows seq[0..2]. */
export function ccPlayOffsetWrites(mem: Uint8Array, version: number, trk: readonly number[], seq: readonly number[]): CCPlayOffsetWrites {
  const offset = (i: number) => word(mem, OFFSETS_TABLE + i * 2);
  const songsets = offset(OFF_SONGSETS);
  const trackLo = offset(OFF_TRACKLO);
  const newSeq = offset(OFF_NEWSEQ);
  const beforeInit: CCByteWrite[] = [];
  const out16 = (addr: number, v: number) => {
    beforeInit.push({ addr, value: v & 0xff }, { addr: addr + 1, value: (v >> 8) & 0xff });
  };
  for (let v = 0; v < 3; v++) {
    const listStart = offset(OFF_TRACK1 + v);
    const ptr = (listStart + (trk[v] ?? 0) * 2) & 0xffff;
    if (version >= 6) {
      beforeInit.push({ addr: trackLo + v, value: ptr & 0xff }, { addr: trackLo + 3 + v, value: ptr >> 8 });
      out16(songsets + v * 2, listStart);
    } else {
      out16(songsets + v * 2, ptr);
    }
  }
  const afterInit = [0, 1, 2].map((v) => ({ addr: newSeq + v, value: ((seq[v] ?? 0) * 4 + 1) & 0xff }));
  return { beforeInit, afterInit };
}
