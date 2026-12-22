/**
 * What the song's channels sound like per instrument. Kept apart from songInstrumentTriggers, which imports
 * the song stores: ToneEngine reads this file, and must not pull those stores into its import cycle.
 */
import { liveScopeFrame } from '@/stores/useOscilloscopeStore';

/** The instrument each channel played last, written by songInstrumentTriggers. */
export const channelInstruments = { current: [] as number[] };

/**
 * What the song's channels playing this instrument sound like right now, summed (-1 to 1), or null when none sounds.
 * A native replayer mixes its whole song itself: an instrument's own output is silent there, only the voices are known.
 */
export function songInstrumentWaveform(id: number): Float32Array | null {
  const frame = liveScopeFrame();
  if (!frame) return null;
  const playing = channelInstruments.current;
  let sum: Float32Array | null = null;
  for (let ch = 0; ch < playing.length; ch++) {
    const voice = playing[ch] === id ? frame[ch] : null;
    if (!voice) continue;
    sum ??= new Float32Array(voice.length);
    const n = Math.min(sum.length, voice.length);
    for (let i = 0; i < n; i++) sum[i] += voice[i] / 32768;
  }
  return sum;
}
