/**
 * The WebSID trace stream of a song voice. WebSID traces 4 streams per chip -
 * its 3 voices and the chip's digi (volume-register sample) output - so song
 * voice k (3 per chip: chip k / 3, voice k % 3) is stream (k / 3) * 4 + k % 3.
 */
export function sidTraceStreamOfVoice(voice: number): number {
  return Math.floor(voice / 3) * 4 + (voice % 3);
}
