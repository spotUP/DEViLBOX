/**
 * soundControlEdits.ts - put a note event INTO a Sound Control track (G5: a note on a row inside an event's duration).
 *
 * A track is a 16-byte name, then 4-byte events until 0xFF: a wait [0x00, steps, 0, 0] or a note [note, steps, sample,
 * volume] (nuade soundcontrol.c: every event advances 4 bytes and holds the voice for its steps). The grid draws an event
 * of n steps as n rows, so a note typed on its k-th row splits it:
 *   [event n]   ->   [event k][note n-k]        (k = 0, only on a wait: the wait becomes the note)
 * every other row stays where it was. The track grows by 0 or 4 bytes.
 *
 * The tracks section is a table of 256 u16 (offset of each track, relative to 0x40, 0 = none) followed by the tracks, and its length
 * is in the header (u32 at 0x10); the samples, position list and instruments follow it and are found from the lengths. The bytes are
 * inserted in place: the header length and the table entries of every track that lies behind the insertion move by the growth.
 */

const HEADER = 0x40;
const u16 = (b: Uint8Array, o: number): number => (b[o] << 8) | b[o + 1];
const u32 = (b: Uint8Array, o: number): number => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

/** `module` with `removed` bytes at `at` replaced by `replacement` (an even growth), the tracks section's length and table kept true. */
function spliceTrack(module: Uint8Array, at: number, removed: number, replacement: number[]): Uint8Array {
  const grown = replacement.length - removed;
  const out = new Uint8Array(module.length + grown);
  out.set(module.subarray(0, at));
  out.set(replacement, at);
  out.set(module.subarray(at + removed), at + replacement.length);
  // The tracks section: its length, and the table entries of the tracks behind the insertion.
  const tracksLen = u32(out, 0x10);
  const put32 = (o: number, v: number): void => { out[o] = v >>> 24; out[o + 1] = (v >>> 16) & 0xff; out[o + 2] = (v >>> 8) & 0xff; out[o + 3] = v & 0xff; };
  put32(0x10, tracksLen + grown);
  for (let t = 0; t < 256; t++) {
    const rel = u16(out, HEADER + t * 2);
    if (rel !== 0 && HEADER + rel > at) {
      const moved = rel + grown;
      out[HEADER + t * 2] = moved >> 8;
      out[HEADER + t * 2 + 1] = moved & 0xff;
    }
  }
  return out;
}

const wait = (steps: number): number[] => (steps > 0 ? [0, steps, 0, 0] : []);

/**
 * `module` with the event at file offset `at` (which lasts `n` steps) split at its `k`-th step (0-based) by `note` (the
 * 4 bytes of the note event; its duration byte is set to the n - k steps left). Throws when `at` is not an event of n steps.
 */
export function soundControlSplitWait(module: Uint8Array, at: number, k: number, n: number, note: Uint8Array): Uint8Array {
  if (module[at] === 0xff || module[at + 1] !== n) throw new RangeError(`no event of ${n} steps at ${at}`);
  if (k < (module[at] === 0 ? 0 : 1) || k >= n) throw new RangeError(`step ${k} is outside the event of ${n}`);
  const typed = [note[0], n - k, note[2], note[3]];
  if (k === 0) return spliceTrack(module, at, 4, typed);
  return spliceTrack(module, at, 4, [module[at], k, module[at + 2], module[at + 3], ...typed]);
}

/**
 * `module` with a note put on a row past the end of a track: [wait gap][note] goes in front of the track's end marker (at file
 * offset `endAt`), `gap` being the steps between the track's last row and the typed one; the note lasts `steps` (one grid row).
 * Throws when `endAt` is not an end marker.
 */
export function soundControlAppendNote(module: Uint8Array, endAt: number, gap: number, note: Uint8Array, steps = 1): Uint8Array {
  if (module[endAt] !== 0xff) throw new RangeError(`no track end at ${endAt}`);
  if (gap < 0 || gap > 255) throw new RangeError(`a gap of ${gap} steps does not fit one wait`);
  return spliceTrack(module, endAt, 0, [...wait(gap), note[0], steps, note[2], note[3]]);
}
