/** A real one-subsong module plus a second subsong that starts the same streams on swapped voices (0 <-> 1, 2 <-> 3). */
export function withSwappedVoicesAsSecondSubsong(file: Uint8Array): Uint8Array {
  const out = file.slice();
  out[5] = ((file[4] & 5) << 1) | ((file[4] & 10) >> 1);
  for (let ch = 0; ch < 4; ch++) out.set(file.subarray(20 + (ch ^ 1) * 4, 24 + (ch ^ 1) * 4), 36 + ch * 4);
  return out;
}
