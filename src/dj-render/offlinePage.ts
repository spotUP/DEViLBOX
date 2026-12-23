/**
 * Turns this page into an offline one: every AudioContext the app asks for is ONE OfflineAudioContext,
 * and every timer runs by audio time once the render starts. The song then plays through the code that
 * plays it in the tracker (same engine, same scheduler), as fast as the machine computes it.
 *
 * Imported before any module that touches audio, timers or storage (main.ts).
 */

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
  /** Render to the end. `onStep` runs at every scheduler step, at audio time `seconds`. */
  render(onStep: (seconds: number) => void): Promise<AudioBuffer>;
}

/** The step the app's 10 ms scheduler and its row timers see, seconds. */
const STEP_SECONDS = 0.05;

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
      const step = async (at: number): Promise<void> => {
        runDueTimers();
        onStep(context.currentTime);
        await macrotask(); // messages to the worklets leave before the audio moves on
        if (at + STEP_SECONDS < seconds) suspendAt(at + STEP_SECONDS).then(() => step(at + STEP_SECONDS)).catch(fail);
        if (at > 0) void resume();
      };
      await step(0);
      return Promise.race([context.startRendering(), failed]);
    },
  };
}
