/**
 * Decode a Furnace sample to linear 16-bit PCM, the way Furnace's
 * DivSample::render() fills data16 before a chip plays it.
 *
 * FurnaceSongParser keeps depths other than 8 and 16 as the raw codec bytes
 * (about length/2 bytes for 4-bit codecs), so an exporter that reads
 * `data[i]` as PCM plays codec bytes for the first half and silence after.
 * Ports of third-party/furnace-master/extern/adpcm/{yma,ymb,bs}_codec.c.
 */
import type { FurnaceSample } from '../import/formats/FurnaceSongParser';

const clamp = (x: number, lo: number, hi: number) => (x > hi ? hi : x < lo ? lo : x);

/** Signed 4-bit nibbles, high nibble first (as the C `(int8)byte << nibble >> 4`). */
function nibbles(bytes: Uint8Array, len: number, step: (n: number) => number): Int16Array {
  const out = new Int16Array(len);
  for (let i = 0; i < len; i++) {
    const b = bytes[i >> 1] ?? 0;
    const n = (i & 1) ? b & 15 : b >> 4;
    out[i] = step(n >= 8 ? n - 16 : n);
  }
  return out;
}

const YMA_STEP_SIZE = [
  16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143,
  157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963,
  1060, 1166, 1282, 1411, 1552,
];
const YMA_DELTA = [1, 3, 5, 7, 9, 11, 13, 15, -1, -3, -5, -7, -9, -11, -13, -15];
const YMA_ADJUST = [-1, -1, -1, -1, 2, 5, 7, 9];
function ymaDecode(bytes: Uint8Array, len: number): Int16Array {
  let stepHist = 0, hist = 0;
  return nibbles(bytes, len, (s) => {
    // C: int16 delta = int8 * uint16 / 8 (truncates toward zero); 12-bit wrap, no saturation.
    const out = (hist + Math.trunc((YMA_DELTA[s & 15] * YMA_STEP_SIZE[stepHist]) / 8)) & 0xfff;
    hist = out & 0x800 ? out - 0x1000 : out;
    stepHist = clamp(stepHist + YMA_ADJUST[s & 7], 0, 48);
    return hist << 4;
  });
}

const YMB_STEP = [57, 57, 57, 57, 77, 102, 128, 153];
function ymbDecode(bytes: Uint8Array, len: number): Int16Array {
  let stepSize = 127, hist = 0;
  return nibbles(bytes, len, (s) => {
    const delta = s & 7, diff = ((1 + (delta << 1)) * stepSize) >> 3;
    const v = (s & 8) ? hist - diff : hist + diff;
    stepSize = clamp((YMB_STEP[delta] * stepSize) >> 6, 127, 24576);
    return (hist = clamp(v, -32768, 32767));
  });
}

const BS_TABLE = [154, 154, 128, 102, 77, 58, 58, 58, 58, 58, 58, 58, 77, 102, 128, 154];
function bsDecode(bytes: Uint8Array, len: number): Int16Array {
  let scale = 10, hist = 0;
  return nibbles(bytes, len, (s) => {
    let delta = ((1 + Math.abs(s << 1)) * scale) >> 1;
    if (s <= 0) delta = -delta;
    hist = clamp(hist + delta, -32768, 32767);
    scale = clamp((scale * BS_TABLE[8 + s]) >> 6, 1, 2000);
    return hist;
  });
}

/**
 * PCM for the sample (Int8Array / Int16Array), or null for a codec not ported yet.
 * Depth 8 / 16 are returned as stored.
 */
export function furnaceSamplePcm(smp: Pick<FurnaceSample, 'data' | 'depth' | 'length'>): Int8Array | Int16Array | null {
  const d = smp.data;
  if (d instanceof Int16Array || d instanceof Int8Array) return d;
  if (smp.depth === 5) return ymaDecode(d, smp.length); // ADPCM-A
  if (smp.depth === 6) return ymbDecode(d, smp.length); // ADPCM-B
  if (smp.depth === 4) return bsDecode(d, smp.length); // QSound ADPCM
  return null;
}
