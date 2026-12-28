/**
 * The offline page is what makes an export free of dropouts: timers follow the audio clock and the
 * context waits at every scheduler step, so a busy main thread only makes the render take longer.
 * Proof: a timer-driven sequencer (as the tracker's scheduler is) renders the same samples whether
 * its callbacks return at once or hold the thread for milliseconds each.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';

const SR = 48000;
const SECONDS = 1.5;
/** offlinePage.ts STEP_SECONDS. */
const STEP = 0.05;

/** Hold the thread for `ms` of real time. */
function burn(ms: number, now: () => number): void {
  const until = now() + ms;
  while (now() < until) { /* busy */ }
}

describe('the offline page under main-thread load', () => {
  beforeAll(() => {
    installRealWebAudio();
    // Test rig only: node-web-audio-api rejects a suspend asked for after rendering started (Chrome
    // accepts it, and the page asks step by step). So the first ask books every step of the page.
    const proto = OfflineAudioContext.prototype;
    const realSuspend = proto.suspend;
    const booked = new WeakMap<OfflineAudioContext, Map<number, Promise<void>>>();
    proto.suspend = function suspend(this: OfflineAudioContext, at: number): Promise<void> {
      let steps = booked.get(this);
      if (!steps) {
        steps = new Map();
        booked.set(this, steps);
        for (let t = STEP; t < this.length / this.sampleRate; t += STEP) steps.set(t, realSuspend.call(this, t));
      }
      return steps.get(at) ?? Promise.reject(new Error(`no step booked at ${at}`));
    };
  });

  it('renders a timer-scheduled sequence sample for sample the same with a busy thread', async () => {
    const realNow = performance.now.bind(performance);
    const { installOfflinePage } = await import('../offlinePage');

    const renderOnce = async (loadMs: number): Promise<{ left: Float32Array; steps: number }> => {
      const page = installOfflinePage(SECONDS, SR);
      const ctx = page.context;
      let notes = 0;
      // A 10 ms scheduler with 100 ms of lookahead, like the tracker's: one note every 125 ms.
      const tick = (): void => {
        burn(loadMs, realNow);
        while (notes * 0.125 < ctx.currentTime + 0.1 && notes * 0.125 < SECONDS - 0.1) {
          const at = notes * 0.125 + 0.06;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.frequency.value = 220 * (1 + (notes % 5));
          gain.gain.setValueAtTime(0, at);
          gain.gain.linearRampToValueAtTime(0.3, at + 0.005);
          gain.gain.linearRampToValueAtTime(0, at + 0.1);
          osc.connect(gain).connect(ctx.destination);
          osc.start(at);
          osc.stop(at + 0.11);
          notes++;
        }
      };
      const timer = setInterval(tick, 10);
      let steps = 0;
      const buffer = await page.render(() => { steps++; });
      clearInterval(timer);
      return { left: buffer.getChannelData(0).slice(), steps };
    };

    const quiet = await renderOnce(0);
    const loaded = await renderOnce(8);
    expect(quiet.left.some((v) => Math.abs(v) > 0.05), 'the sequence sounds').toBe(true);
    expect(loaded.steps).toBe(quiet.steps);
    let differ = 0;
    for (let i = 0; i < quiet.left.length; i++) if (quiet.left[i] !== loaded.left[i]) differ++;
    expect(differ, 'samples that differ under load').toBe(0);
  }, 60_000);
});
