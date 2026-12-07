// Byte detection for 8 Voices (Shining 1989) songs. Synchronous, because FormatRegistry's
// header sniff is synchronous; the song itself is read by the C++ loader (voices8-wasm).
// Layout (editor routines $18ac/$1bca): 36 sample entries x 32 bytes (name[20], u32 BE
// length, 8 zero bytes), speed 0x480, song length 0x481, order[128] 0x482, patterns 0x502.
const SLOTS = 36;
const SPEED_AT = 0x480;
const PAT_AT = 0x502;
const PAT_SIZE = 64 * 8 * 4;

export function isVoices8Format(buf: ArrayBuffer | Uint8Array): boolean {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b.length < PAT_AT + 0x20) return false;
  let named = 0;
  for (let s = 0; s < SLOTS; s++) {
    const o = s * 32;
    for (let k = 24; k < 32; k++) if (b[o + k] !== 0) return false;
    if (b[o + 20] !== 0) return false; // length < 16 MB
    for (let k = 0; k < 20; k++) {
      const c = b[o + k];
      if (c !== 0 && (c < 0x20 || c > 0x7e)) return false;
    }
    if (b[o] !== 0) named++;
  }
  const speed = b[SPEED_AT];
  const len = b[SPEED_AT + 1];
  if (named === 0 || speed === 0 || speed > 15 || len === 0 || len > 128) return false;
  for (let i = 0; i < 128; i++) if (b[SPEED_AT + 2 + i] > 63) return false;
  // The first pattern's cells, as far as the bytes reach, decode: note <= 36, sample < 36.
  const end = Math.min(b.length, PAT_AT + PAT_SIZE) & ~3;
  for (let p = PAT_AT; p < end; p += 4) if (b[p] > 36 || b[p + 1] >= SLOTS) return false;
  return true;
}
