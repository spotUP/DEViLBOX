/**
 * renderSpeechSample - text to a mono sample through SAM (the vendored SamJs our SAM synth plays).
 *
 * Audio Sculpture's sample editor has "Text to synthesize": type text, render it into the sample. This is that
 * action on our existing speech engine; SAM renders 22050 Hz mono.
 */
// @ts-expect-error -- SamJs is a JavaScript library without types
import SamJs from './samjs';

export const SAM_SAMPLE_RATE = 22050;

export interface SpeechSampleOptions {
  /** SAM speed: lower is faster (SAM default 72). */
  speed: number;
  /** SAM pitch: lower is higher (SAM default 64). */
  pitch: number;
  mouth: number;
  throat: number;
}

export const DEFAULT_SPEECH_SAMPLE: SpeechSampleOptions = { speed: 72, pitch: 64, mouth: 128, throat: 128 };

/** The spoken `text` as Float32 PCM at SAM_SAMPLE_RATE, or null when SAM renders nothing. */
export function renderSpeechSample(text: string, opts: SpeechSampleOptions = DEFAULT_SPEECH_SAMPLE): Float32Array | null {
  if (!text.trim()) return null;
  const sam = new SamJs({ ...opts, singmode: false, phonetic: false });
  const buf: Float32Array | false = sam.buf32(text, false);
  return buf && buf.length > 0 ? buf : null;
}
