/**
 * Was a live take damaged while it was recorded?
 *
 * A live take reads the export tap through a ScriptProcessorNode. When the page is too busy to
 * answer one of its blocks in time, the browser drops that block: the audio clock moves on and the
 * take is one block short at that point, a jump in the file. The guard compares the audio clock of
 * each block with the frames received so far.
 *
 * Second signal: seconds the output device played without data (AudioContext.playbackStats). The
 * graph itself is still computed whole then, but a player that is fed by the wall clock (a second
 * AudioContext, a stream bridge) loses sound. Judged with the measured overload limit, and only on
 * a take as long as the window that limit was measured over, so the burst of a song start does not
 * refuse a short take.
 */
import { OVERLOAD_LOST_SHARE, OVERLOAD_WINDOW_SEC } from '@/lib/audio/audioOverload';

/** A live take that lost sound. Nothing is written from it. */
export class DamagedTakeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DamagedTakeError';
  }
}

export class TakeGuard {
  private nextFrame: number | null = null;
  /** Frames the audio clock passed that no block delivered. */
  lostFrames = 0;

  /** One received block: `clockFrame` is the audio clock of its first frame, `frames` its length. */
  block(clockFrame: number, frames: number): void {
    if (this.nextFrame !== null && clockFrame - this.nextFrame > frames / 2) this.lostFrames += clockFrame - this.nextFrame;
    this.nextFrame = clockFrame + frames;
  }

  /** What went wrong, for the user; null for a clean take. `underrunSec`: output seconds without data during the take; `shortFrames`: frames the take ended before its length. */
  verdict(sampleRate: number, takeSec: number, underrunSec = 0, shortFrames = 0): string | null {
    if (this.lostFrames > 0) {
      return `The recording lost ${Math.ceil((this.lostFrames / sampleRate) * 1000)} ms of sound because the computer was too busy.`;
    }
    if (shortFrames > 0) {
      return `The recording ended ${Math.ceil((shortFrames / sampleRate) * 1000)} ms before the song did because the computer was too busy.`;
    }
    if (takeSec >= OVERLOAD_WINDOW_SEC && underrunSec / takeSec >= OVERLOAD_LOST_SHARE) {
      return `The sound broke up while the song was recorded (${Math.ceil(underrunSec * 1000)} ms of output without sound).`;
    }
    return null;
  }
}

export const DAMAGED_TAKE_ADVICE = 'No file was written. Close other tabs and programs, then export again.';
