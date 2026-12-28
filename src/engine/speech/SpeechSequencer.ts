/**
 * Generic timed speech frame playback engine.
 *
 * Queues frames with per-frame duration and calls onFrame() for each.
 * Used by all speech synths to sequence phoneme/allophone playback.
 */
export interface SpeechFrame<T> {
  data: T;
  durationMs: number;
}

export class SpeechSequencer<T> {
  private _queue: SpeechFrame<T>[] = [];
  private _currentIndex = 0;
  private _timer: ReturnType<typeof setTimeout> | null = null;
  private _speaking = false;
  private _loop = false;
  /** The last frame sounds until `release`; `_holding` once it is reached. */
  private _hold = false;
  private _holding = false;
  private _onFrame: ((data: T) => void) | null = null;
  private _onDone: (() => void) | null = null;

  constructor(onFrame: (data: T) => void, onDone?: () => void) {
    this._onFrame = onFrame;
    this._onDone = onDone ?? null;
  }

  /** Queue and start speaking a sequence of frames. `hold`: the last one sounds until `release`. */
  speak(frames: SpeechFrame<T>[], loop = false, hold = false): void {
    this.stop();
    this._hold = hold;
    this._queue = frames;
    this._currentIndex = 0;
    this._loop = loop;
    this._speaking = true;
    this._playNext();
  }

  /** The key up of held speech: these frames follow, at once when the hold is reached. */
  release(frames: SpeechFrame<T>[]): void {
    if (!this._hold) return;
    this._hold = false;
    this._queue = [...this._queue, ...frames];
    if (!this._holding) return;
    this._holding = false;
    this._playNext();
  }

  /** Stop current playback */
  stop(): void {
    if (this._timer !== null) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    this._speaking = this._hold = this._holding = false;
    this._queue = [];
    this._currentIndex = 0;
  }

  /** Whether speech is currently playing */
  get isSpeaking(): boolean {
    return this._speaking;
  }

  private _playNext(): void {
    if (this._currentIndex >= this._queue.length) {
      if (this._loop && this._queue.length > 0) {
        this._currentIndex = 0;
      } else if (this._hold) {
        this._holding = true;
        return;
      } else {
        this._speaking = false;
        this._onDone?.();
        return;
      }
    }

    const frame = this._queue[this._currentIndex];
    this._onFrame?.(frame.data);
    this._currentIndex++;

    this._timer = setTimeout(() => {
      this._timer = null;
      this._playNext();
    }, frame.durationMs);
  }

  dispose(): void {
    this.stop();
    this._onFrame = null;
    this._onDone = null;
  }
}
