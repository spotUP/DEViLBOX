// Pure: no store or engine imports, so the MOD exporter can use it without loading the app graph.
/**
 * Float buffer (channel 0; Paula is mono) as 8-bit signed Amiga PCM stored in unsigned bytes, stretched over
 * `length` frames: the chip sample's own byte count, so the edit spans the same time at the chip sample's
 * period. Shrinking averages each output frame's source span (a box filter against aliasing); growing
 * interpolates linearly.
 */
export function bufferToAmigaPcm8(buffer: AudioBuffer, length = buffer.length): Uint8Array {
  const f32 = buffer.getChannelData(0);
  const n = f32.length;
  const r = n / length;
  const pcm8 = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    let v: number;
    if (r === 1) v = f32[i];
    else if (r > 1) {
      const a = Math.floor(i * r), b = Math.max(a + 1, Math.min(n, Math.floor((i + 1) * r)));
      v = 0;
      for (let k = a; k < b; k++) v += f32[k];
      v /= b - a;
    } else {
      const t = Math.max(0, (i + 0.5) * r - 0.5), k = Math.min(n - 1, Math.floor(t)), k1 = Math.min(n - 1, k + 1);
      v = f32[k] + (f32[k1] - f32[k]) * (t - k);
    }
    const s8 = Math.round(Math.max(-1, Math.min(1, v)) * 127);
    pcm8[i] = s8 < 0 ? s8 + 256 : s8;
  }
  return pcm8;
}
