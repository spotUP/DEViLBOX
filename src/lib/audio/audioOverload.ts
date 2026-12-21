/**
 * Is the audio thread over its budget?
 *
 * Signal: seconds of audio the device had to play without data. Chrome reports
 * them as AudioContext.playbackStats.underrunDuration (cumulative, refreshed
 * once per second). Without that API the same loss shows as currentTime falling
 * behind the wall clock, because a context only counts the audio it rendered.
 *
 * Pure, so the limits are testable without an AudioContext.
 */

/** Same span the silence judge waits, so both faults are named after the same time. */
export const OVERLOAD_WINDOW_SEC = 12;

/**
 * Lost share that counts as a fault. Measured (thoughts/spot/todos.md,
 * AUDIO-LEAK-UNDERRUN): 0.56 % over a healthy session including its start-up
 * burst, 0.07 % in healthy play, 3.2 % in a session heard to break up. The
 * limit is the geometric mean of 0.56 and 3.2, equally far from both.
 */
export const OVERLOAD_LOST_SHARE = 0.013;

/** Recovered: back at or under the worst healthy session. */
export const OVERLOAD_CLEAR_SHARE = 0.0056;

/**
 * One burst (a song load) can lose more than the limit inside one window, and
 * it is over when it is reported. An overloaded thread loses time all along, so
 * at least half of the samples must show a loss. Chosen, not measured.
 */
export const OVERLOAD_LOSSY_SAMPLES = 0.5;

export class OverloadWindow {
  private samples: Array<{ atSec: number; lostSec: number }> = [];
  private overloaded = false;

  /** `lostSec` is cumulative. Returns whether the audio thread is overloaded now. */
  observe(atSec: number, lostSec: number): boolean {
    this.samples.push({ atSec, lostSec });
    while (this.samples.length > 2 && atSec - this.samples[1].atSec >= OVERLOAD_WINDOW_SEC) this.samples.shift();
    const span = atSec - this.samples[0].atSec;
    if (span < OVERLOAD_WINDOW_SEC) return this.overloaded;

    const share = (lostSec - this.samples[0].lostSec) / span;
    let lossy = 0;
    for (let i = 1; i < this.samples.length; i++) {
      if (this.samples[i].lostSec > this.samples[i - 1].lostSec) lossy++;
    }
    if (this.overloaded) this.overloaded = share > OVERLOAD_CLEAR_SHARE;
    else this.overloaded = share >= OVERLOAD_LOST_SHARE && lossy >= OVERLOAD_LOSSY_SAMPLES * (this.samples.length - 1);
    return this.overloaded;
  }

  reset(): void {
    this.samples = [];
    this.overloaded = false;
  }
}
