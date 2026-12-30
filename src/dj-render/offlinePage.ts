/**
 * Turns this page into an offline one: every AudioContext the app asks for is ONE OfflineAudioContext,
 * and every timer runs by audio time once the render starts. The song then plays through the code that
 * plays it in the tracker (same engine, same scheduler), as fast as the machine computes it.
 *
 * Imported before any module that touches audio, timers or storage (main.ts).
 */

import { rendersDone } from '@/engine/audio/pendingRenders';

type Timer = { due: number; every: number | null; run: () => void };

const nativeSetInterval = window.setInterval.bind(window);
const nativeNow = performance.now.bind(performance);
const timers = new Map<number, Timer>();
let nextTimerId = 1;
/** Audio-time clock (ms) while rendering; null: real time. */
let audioClock: (() => number) | null = null;

const nowMs = (): number => (audioClock ? audioClock() : nativeNow());

function runDueTimers(): void {
  const now = nowMs();
  const due = [...timers].filter(([, t]) => t.due <= now).sort((a, b) => a[1].due - b[1].due);
  for (const [id, t] of due) {
    if (!timers.has(id)) continue; // cleared by an earlier one
    if (t.every === null) timers.delete(id);
    else t.due = now + t.every;
    try { t.run(); } catch (err) { console.error('[dj-render] timer failed:', err); }
  }
}

function addTimer(handler: TimerHandler, ms: number | undefined, repeat: boolean, args: unknown[]): number {
  const id = nextTimerId++;
  const delay = Math.max(0, Number(ms) || 0);
  timers.set(id, {
    due: nowMs() + delay,
    every: repeat ? Math.max(1, delay) : null,
    run: () => { if (typeof handler === 'function') handler(...args); },
  });
  return id;
}

/** A turn of the event loop that no timer clamp slows down: posted messages and promises land before it. */
function macrotask(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => { port1.close(); resolve(); };
    port2.postMessage(0);
  });
}

export interface OfflinePage {
  context: OfflineAudioContext;
  /** Render to the end. `onStep` runs at every scheduler step, at audio time `seconds`, with what the step before it played. */
  render(onStep: (seconds: number, left: Float32Array<ArrayBuffer>, right: Float32Array<ArrayBuffer>) => void): Promise<AudioBuffer>;
}

/** The step the app's 10 ms scheduler and its row timers see, seconds. */
const STEP_SECONDS = 0.05;

/** An analyser keeps at least this many frames: more than one step (0.05 s, rounded up to a render quantum). */
const TAP_FRAMES = 4096;

/**
 * An offline context hands its audio over only at the end. This hears the destination's input meanwhile: whatever
 * connects to the destination also feeds two analysers, read between the steps. It changes no audio.
 */
function tapDestination(context: OfflineAudioContext): (frames: number) => [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const sum = context.createGain();
  sum.channelCount = 2;
  sum.channelCountMode = 'explicit';
  const split = context.createChannelSplitter(2);
  sum.connect(split);
  const sides = [0, 1].map((side) => {
    const analyser = context.createAnalyser();
    analyser.fftSize = TAP_FRAMES;
    split.connect(analyser, side);
    return analyser;
  });

  const proto = AudioNode.prototype as unknown as Record<'connect' | 'disconnect', (this: AudioNode, ...args: unknown[]) => unknown>;
  const { connect, disconnect } = proto;
  proto.connect = function (this: AudioNode, ...args: unknown[]) {
    if (args[0] === context.destination) connect.call(this, sum, ...args.slice(1, 2));
    return connect.apply(this, args);
  };
  proto.disconnect = function (this: AudioNode, ...args: unknown[]) {
    if (args[0] === context.destination) disconnect.call(this, sum, ...args.slice(1, 2));
    return disconnect.apply(this, args);
  };

  const heard = new Float32Array(TAP_FRAMES);
  return (frames) => {
    const [left, right] = sides.map((analyser) => {
      analyser.getFloatTimeDomainData(heard);
      return heard.slice(TAP_FRAMES - frames);
    });
    return [left, right];
  };
}

export function installOfflinePage(seconds: number, sampleRate: number): OfflinePage {
  // The tracker's settings are read here, never written.
  Storage.prototype.setItem = () => undefined;
  Storage.prototype.removeItem = () => undefined;
  Storage.prototype.clear = () => undefined;

  const win = window as unknown as Record<string, unknown>;
  win.setTimeout = (h: TimerHandler, ms?: number, ...a: unknown[]) => addTimer(h, ms, false, a);
  win.setInterval = (h: TimerHandler, ms?: number, ...a: unknown[]) => addTimer(h, ms, true, a);
  win.clearTimeout = win.clearInterval = (id?: number) => { if (id !== undefined) timers.delete(id); };
  performance.now = nowMs;
  nativeSetInterval(() => { if (!audioClock) runDueTimers(); }, 4);

  const context = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
  const heardSince = tapDestination(context);
  const suspendAt = context.suspend.bind(context);
  const resume = context.resume.bind(context);
  const noop = () => Promise.resolve();
  for (const [name, value] of Object.entries({ state: 'running', baseLatency: 0, outputLatency: 0, resume: noop, suspend: noop, close: noop })) {
    Object.defineProperty(context, name, { value, configurable: true, writable: true });
  }
  Object.defineProperty(context, 'getOutputTimestamp', {
    value: () => ({ contextTime: context.currentTime, performanceTime: nowMs() }),
  });

  // `x instanceof AudioContext` (Tone, standardized-audio-context, our helpers) reads this prototype.
  const Shim = function AudioContext() { return context; };
  Shim.prototype = OfflineAudioContext.prototype;
  win.AudioContext = win.webkitAudioContext = Shim;

  return {
    context,
    async render(onStep) {
      const zero = nowMs();
      audioClock = () => zero + context.currentTime * 1000;
      // An error in a later step leaves the context suspended: it ends the render here.
      let fail: (reason: unknown) => void = () => undefined;
      const failed = new Promise<never>((_, reject) => { fail = reject; });
      let heardTo = 0;
      const step = async (at: number): Promise<void> => {
        const now = Math.round(context.currentTime * sampleRate);
        const heard = heardSince(now - heardTo);
        heardTo = now;
        runDueTimers();
        onStep(context.currentTime, ...heard);
        await rendersDone(); // drum hits that a changed control asked for
        await macrotask(); // messages to the worklets leave before the audio moves on
        if (at + STEP_SECONDS < seconds) suspendAt(at + STEP_SECONDS).then(() => step(at + STEP_SECONDS)).catch(fail);
        if (at > 0) void resume();
      };
      await step(0);
      return Promise.race([context.startRendering(), failed]);
    },
  };
}
