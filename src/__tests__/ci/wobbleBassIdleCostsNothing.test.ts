/**
 * Owner 2026-12-21: after about 40 Test Wobble instruments the audio dropped out, sounded garbled, and pattern playback
 * went silent ("it has happened many times"). Every idle Wobble Bass ran its whole graph (about 40 Tone.Signals, six
 * filters, a looping LFO) at creation, so 41 idle instances rendered 4 s in 7.1 s: over the audio thread's budget.
 * An idle Wobble Bass must cost about nothing, and a note after idle must still sound and stop after its release.
 * Real Tone rendered offline (no device is opened).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import type { WobbleBassConfig } from '@/types/instrument';

let Tone: typeof import('tone');
let factory: typeof import('@/engine/factories/CommunitySynthFactory');
let DEFAULTS: WobbleBassConfig;

beforeAll(async () => {
  installRealWebAudio();
  Tone = await import('tone');
  factory = await import('@/engine/factories/CommunitySynthFactory');
  DEFAULTS = (await import('@/types/instrument/defaults')).DEFAULT_WOBBLE_BASS;
}, 300000);

interface Wobble {
  connect: (d: unknown) => void;
  triggerAttack: (n: string, t: number, v: number) => void;
  triggerRelease: (n: string, t: number) => void;
  dispose: () => void;
}

const RATE = 48000;
const create = () =>
  factory.createWobbleBass({ id: 1, synthType: 'WobbleBass', wobbleBass: DEFAULTS } as never) as unknown as Wobble;

/** Wall time of an offline render of `count` idle instances. */
async function idleRenderMs(count: number, seconds: number): Promise<number> {
  const started = performance.now();
  await Tone.Offline(() => {
    for (let i = 0; i < count; i++) create().connect(Tone.getDestination());
  }, seconds, 1, RATE);
  return performance.now() - started;
}

describe('Wobble Bass idle cost', () => {
  it('renders 24 idle instances about as fast as none', async () => {
    await idleRenderMs(1, 0.2); // warm the module graph and the JIT
    const none = await idleRenderMs(0, 2);
    const idle = await idleRenderMs(24, 2);
    console.log(`[wobble idle] 0 instances ${none.toFixed(0)} ms, 24 idle instances ${idle.toFixed(0)} ms (2 s at 48 kHz)`);
    // Before the fix 24 idle instances took about 2 s here (one instance alone about 30 ms).
    expect(idle).toBeLessThan(none + 150);
  }, 120000);

  // Tone.Offline runs every scheduled callback before it renders any audio, so a graph disposed inside the render
  // window is already gone when the audio is made. Each render therefore ends before the last dispose timer fires.
  const render = (duration: number, schedule: (at: (time: number, act: () => void) => void, wb: ReturnType<typeof create>) => void, asLive = false) =>
    Tone.Offline((ctx) => {
      // The synth never sleeps in an offline render (export); asLive lets it sleep here as it does in the app.
      if (asLive) Object.defineProperty(ctx, 'isOffline', { value: false });
      // Tone.Offline makes its context current only for this callback; in the app the synth's context always is.
      const at = (time: number, act: () => void) => ctx.setTimeout(() => {
        const outer = Tone.getContext();
        Tone.setContext(ctx);
        act();
        Tone.setContext(outer);
      }, time);
      const wb = create();
      wb.connect(Tone.getDestination());
      schedule(at, wb);
    }, duration, 1, RATE);
  const rmsOf = (buf: { getChannelData(c: number): Float32Array }) => (from: number, to: number) => {
    const d = buf.getChannelData(0);
    let s = 0;
    const a = Math.floor(from * RATE), b = Math.floor(to * RATE);
    for (let i = a; i < b; i++) s += d[i] * d[i];
    return Math.sqrt(s / (b - a));
  };

  it('sounds a note after idle and stops after its release', async () => {
    let buildMs = 0;
    // Release tail is at most 0.3 s; the graph is disposed 0.3 + 0.25 s after the release, past this render's end.
    const rms = rmsOf(await render(1.85, (at, wb) => {
      at(0.95, () => {
        const started = performance.now();
        wb.triggerAttack('A2', 1.0, 1);
        buildMs = performance.now() - started;
      });
      at(1.25, () => wb.triggerRelease('A2', 1.3));
    }));
    console.log(`[wobble idle] first attack after idle took ${buildMs.toFixed(1)} ms of main thread`);
    expect(rms(0.1, 0.95)).toBeLessThan(1e-4); // idle
    expect(rms(1.05, 1.3)).toBeGreaterThan(0.02); // the note
    expect(rms(1.7, 1.85)).toBeLessThan(1e-4); // gone after the release tail
  }, 120000);

  it('sounds again when a note comes after the idle graph was disposed', async () => {
    let rebuildMs = 0;
    const rms = rmsOf(await render(2.8, (at, wb) => {
      at(0.15, () => wb.triggerAttack('A2', 0.2, 1));
      at(0.35, () => wb.triggerRelease('A2', 0.4)); // disposed at about 1.0 s
      at(1.95, () => {
        const started = performance.now();
        wb.triggerAttack('A2', 2.0, 1);
        rebuildMs = performance.now() - started;
      });
      at(2.25, () => wb.triggerRelease('A2', 2.3));
    }, true));
    console.log(`[wobble idle] attack after dispose (rebuild) took ${rebuildMs.toFixed(1)} ms of main thread`);
    // Offline, every timer runs before audio is rendered, so a silent first note proves the graph was disposed.
    expect(rms(0.25, 0.4)).toBeLessThan(1e-4);
    expect(rms(2.05, 2.3)).toBeGreaterThan(0.02);
  }, 120000);

  it('never sleeps during an offline render (export), so a note after a long gap still sounds', async () => {
    const rms = rmsOf(await render(2.8, (at, wb) => {
      at(0.15, () => wb.triggerAttack('A2', 0.2, 1));
      at(0.35, () => wb.triggerRelease('A2', 0.4));
      at(1.95, () => wb.triggerAttack('A2', 2.0, 1));
      at(2.25, () => wb.triggerRelease('A2', 2.3));
    }));
    expect(rms(0.25, 0.4)).toBeGreaterThan(0.02);
    expect(rms(2.05, 2.3)).toBeGreaterThan(0.02);
  }, 120000);
});
