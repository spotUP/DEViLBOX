/**
 * The sample editor's view of a sample's loop, read from and written to the
 * instrument's `sample` - the one place loop state lives.
 *
 * The engine plays `sample.loop` / `loopStart` / `loopEnd` (frames at
 * `sample.sampleRate`, the rate the ORIGINAL sample plays at its natural
 * pitch - 8363 Hz for a MOD sample, whatever its decoded buffer runs at).
 * The editor works in 0-1 positions over the decoded buffer. These two
 * functions convert between them; nothing else keeps a copy.
 *
 * The editor used to keep its own copy in `parameters` (loop off by default)
 * and copy it over `sample` on mount, so opening an imported chip sample in
 * the editor switched its loop off and set its rate to the decoded buffer's:
 * held notes played a one-shot 20 ms blip - a click.
 */
import type { SampleConfig } from '@typedefs/instrument';

export type LoopType = 'off' | 'forward' | 'pingpong';

export interface SampleLoopView {
  loopEnabled: boolean;
  /** 0-1 over the sample's length */
  loopStart: number;
  /** 0-1 over the sample's length */
  loopEnd: number;
  loopType: LoopType;
}

export const LOOP_VIEW_KEYS: ReadonlyArray<keyof SampleLoopView> = ['loopEnabled', 'loopStart', 'loopEnd', 'loopType'];

type LoopFields = Pick<SampleConfig, 'loop' | 'loopStart' | 'loopEnd' | 'loopType' | 'sampleRate'>;

/** The sample's length in its own frames (at `sample.sampleRate`). */
function sampleFrames(sample: Partial<LoopFields> | undefined, bufferDuration: number, bufferRate: number): number {
  return Math.round(bufferDuration * (sample?.sampleRate || bufferRate));
}

/** The loop as the editor shows it. Without a decoded buffer the positions are the whole sample. */
export function sampleLoopToView(sample: Partial<LoopFields> | undefined, bufferDuration: number | undefined, bufferRate: number | undefined): SampleLoopView {
  const loopEnabled = sample?.loop === true;
  const loopType: LoopType = sample?.loopType && sample.loopType !== 'off' ? sample.loopType : 'forward';
  const total = bufferDuration && bufferRate ? sampleFrames(sample, bufferDuration, bufferRate) : 0;
  const start = sample?.loopStart ?? 0;
  const end = sample?.loopEnd ?? 0;
  if (total <= 0) return { loopEnabled, loopStart: 0, loopEnd: 1, loopType };
  // loopEnd <= loopStart means "to the end" to the engine; show it that way.
  const loopStart = Math.max(0, Math.min(1, start / total));
  const loopEnd = end > start ? Math.max(loopStart, Math.min(1, end / total)) : 1;
  return { loopEnabled, loopStart, loopEnd, loopType };
}

/**
 * The `sample` fields an editor loop change writes, or null when the change
 * has no loop keys. Positions become frames at the sample's own rate; the
 * rate is written only when the sample has none (the engine would otherwise
 * read the frames at its 8363 Hz default).
 */
export function viewLoopToSample(
  change: Partial<SampleLoopView>,
  sample: Partial<LoopFields> | undefined,
  bufferDuration: number,
  bufferRate: number,
): Partial<LoopFields> | null {
  const out: Partial<LoopFields> = {};
  if (change.loopEnabled !== undefined) out.loop = change.loopEnabled;
  // An imported one-shot carries loopType 'off'; exporters and the chip-RAM patch read that as no loop.
  if (change.loopEnabled && sample?.loopType === 'off') out.loopType = 'forward';
  if (change.loopType !== undefined) out.loopType = change.loopType;
  if (change.loopStart !== undefined || change.loopEnd !== undefined) {
    const total = sampleFrames(sample, bufferDuration, bufferRate);
    if (total > 0) {
      if (change.loopStart !== undefined) out.loopStart = Math.round(Math.max(0, Math.min(1, change.loopStart)) * total);
      if (change.loopEnd !== undefined) out.loopEnd = Math.round(Math.max(0, Math.min(1, change.loopEnd)) * total);
      if (!sample?.sampleRate) out.sampleRate = bufferRate;
    }
  }
  // Switched on with no region written (no decoded length to place one): a MOD "no loop" region of
  // 0..2 frames would loop as silence, so the loop becomes the whole sample (end <= start is "to the end").
  if (change.loopEnabled && out.loopStart === undefined && out.loopEnd === undefined) {
    const span = (sample?.loopEnd ?? 0) - (sample?.loopStart ?? 0);
    if (span > 0 && span <= 2) { out.loopStart = 0; out.loopEnd = 0; }
  }
  return Object.keys(out).length ? out : null;
}

/** A sample record for an instrument that has only `parameters.sampleUrl`, so a loop edit has somewhere to live. */
export function newSampleConfig(url: string | null): SampleConfig {
  return { url: url ?? '', baseNote: 'C4', detune: 0, loop: false, loopStart: 0, loopEnd: 0, reverse: false, playbackRate: 1 };
}

/**
 * The `sample` record after a processor (enhancer, filter, resampler...) replaced the audio with `url`, or
 * undefined when the instrument has neither a sample nor a loop to write. sample.url wins over
 * parameters.sampleUrl in the editor and the engine, so it must follow every replacement, loop or not;
 * audioBuffer is dropped because the engine reads it before url.
 */
export function sampleAfterReplace(
  sample: SampleConfig | undefined,
  url: string,
  loopFields: Partial<LoopFields> | null,
  pitch?: { baseNote: string; detune: number },
): SampleConfig | undefined {
  if (!sample && !loopFields) return undefined;
  return { ...(sample ?? newSampleConfig(url)), ...loopFields, ...pitch, url, audioBuffer: undefined };
}

/** The smallest loop the editor's handles keep apart (0-1 of the sample). */
export const MIN_LOOP_VIEW_SPAN = 0.005;

/**
 * The region a loop gets when it is switched on. A region with no room to drag (a MOD's "no loop"
 * is 0..2 frames, the default is the whole sample) would put both handles on the canvas edge, the
 * start handle pinned at 0; it becomes the middle half instead. A real region is kept.
 */
export function loopRegionOnEnable(loopStart: number, loopEnd: number): { loopStart: number; loopEnd: number } {
  const whole = loopStart === 0 && loopEnd === 1;
  return whole || loopEnd - loopStart < MIN_LOOP_VIEW_SPAN ? { loopStart: 0.25, loopEnd: 0.75 } : { loopStart, loopEnd };
}

/** The preview's loop in seconds of a buffer `duration` long, from the editor's 0-1 loop. */
export function previewLoopSeconds(loopStart: number, loopEnd: number, duration: number): { startNorm: number; endNorm: number; loopStartSec: number; loopEndSec: number } {
  const startNorm = Math.max(0, Math.min(0.99, loopStart));
  const endNorm = Math.max(startNorm + 0.001, Math.min(1, loopEnd));
  return { startNorm, endNorm, loopStartSec: startNorm * duration, loopEndSec: endNorm * duration };
}

/**
 * One period of a ping-pong loop over src[startFrame, endFrame), laid out as a
 * forward-looping buffer to start right after a one-shot attack that played
 * src[0 .. endFrame-1]. It begins on the BACKWARD leg (src[endFrame-2] down to
 * src[startFrame]) then runs forward (src[startFrame+1] .. src[endFrame-1]), so
 * playback reverses the first time it reaches the loop end and every seam
 * (attack -> cycle, turn, wrap) joins adjacent source frames.
 * Length 2*len - 2; empty when the loop is shorter than 2 frames.
 */
export function buildPingPongCycle(src: Float32Array, startFrame: number, endFrame: number): Float32Array<ArrayBuffer> {
  const len = endFrame - startFrame;
  if (len < 2) return new Float32Array(0);
  const cycle = new Float32Array(2 * len - 2);
  for (let i = 0; i < len - 1; i++) cycle[i] = src[endFrame - 2 - i];
  for (let i = 0; i < len - 1; i++) cycle[len - 1 + i] = src[startFrame + 1 + i];
  return cycle;
}

/** Where the editor's playhead is in the sample: `pos` in seconds of the sample, `dir` -1 on a ping-pong's backward leg. */
export interface LoopPlayhead { pos: number; dir: 1 | -1 }

/**
 * Move the playhead `dt` seconds of the sample (wall seconds x playback rate) the way Web Audio moves
 * the sounding source: forward to the loop end, then wrapped to the loop start (a ping-pong reflects
 * there instead). Stepped per frame with the loop as it is now, so a loop handle dragged while the
 * note sounds moves the next wrap like it moves the audio's, instead of re-deriving the phase from the
 * attack with the new region.
 */
export function advanceLoopPlayhead(p: LoopPlayhead, dt: number, loopStartSec: number, loopEndSec: number, loopType: LoopType): LoopPlayhead {
  const region = loopEndSec - loopStartSec;
  if (loopType === 'off' || region <= 0) return { pos: p.pos + dt, dir: 1 };
  if (loopType === 'forward') {
    const pos = p.pos + dt;
    return { pos: pos >= loopEndSec ? loopStartSec + ((pos - loopEndSec) % region) : pos, dir: 1 };
  }
  if (p.dir === 1) {
    const pos = p.pos + dt;
    if (pos < loopEndSec) return { pos, dir: 1 };
    const t = (pos - loopEndSec) % (2 * region);
    return t < region ? { pos: loopEndSec - t, dir: -1 } : { pos: loopStartSec + (t - region), dir: 1 };
  }
  const pos = p.pos - dt;
  if (pos > loopStartSec) return { pos, dir: -1 };
  const t = (loopStartSec - pos) % (2 * region);
  return t < region ? { pos: loopStartSec + t, dir: 1 } : { pos: loopEndSec - (t - region), dir: -1 };
}
