/**
 * A real Web Audio implementation for tests: node-web-audio-api renders audio
 * in Node, so a test can build the real `DubBus` (and real Tone) on an
 * OfflineAudioContext and measure what comes out of it, instead of asserting
 * on source text.
 *
 * Call `installRealWebAudio()` before importing Tone or anything that imports
 * it: Tone creates its default context, and checks `instanceof` against these
 * globals, at module load.
 */
import * as webAudio from 'node-web-audio-api';
import { dirname, join } from 'node:path';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { readFile } from 'node:fs/promises';
import { resolveObjectURL } from 'node:buffer';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';

/** Worklet modules and public files still loading — see `audioLoadsSettled`. */
const inFlight = new Map<symbol, string>();
/** Captured at load, so waiting for real I/O works under fake timers. */
const realSetTimeout = globalThis.setTimeout.bind(globalThis);

/** Wait `ms` of real time, whatever the test has done to the timers. */
export const realDelay = (ms: number): Promise<void> => new Promise((resolve) => realSetTimeout(resolve, ms));
const track = <T>(p: Promise<T>, name: string): Promise<T> => {
  const load = Symbol(name);
  inFlight.set(load, name);
  return p.finally(() => { inFlight.delete(load); });
};

/**
 * Resolve once nothing has been loading for `quietMs` of real time. A
 * worklet effect splices itself in when its module and WASM arrive, so a
 * render started before then has its graph change under it. Waits on the
 * real clock, so it works while a test runs on fake timers.
 */
export async function audioLoadsSettled(quietMs = 300, timeoutMs = 15000): Promise<void> {
  const now = () => Number(process.hrtime.bigint() / 1_000_000n);
  const start = now();
  let quietSince = inFlight.size === 0 ? now() : 0;
  while (now() - start < timeoutMs) {
    await new Promise((resolve) => realSetTimeout(resolve, 25));
    if (inFlight.size > 0) { quietSince = 0; continue; }
    if (!quietSince) quietSince = now();
    if (now() - quietSince >= quietMs) return;
  }
  const stuck = [...inFlight.values()].join(', ');
  // A load that never ends belongs to this caller only; kept, it failed every later one in the same process.
  inFlight.clear();
  throw new Error(`audio loads still in flight after ${timeoutMs} ms (${stuck})`);
}

const GLOBALS = [
  'AnalyserNode', 'AudioBuffer', 'AudioBufferSourceNode', 'AudioContext', 'AudioDestinationNode',
  'AudioListener', 'AudioNode', 'AudioParam', 'AudioScheduledSourceNode', 'AudioWorklet',
  'AudioWorkletNode', 'BaseAudioContext', 'BiquadFilterNode', 'ChannelMergerNode',
  'ChannelSplitterNode', 'ConstantSourceNode', 'ConvolverNode', 'DelayNode',
  'DynamicsCompressorNode', 'GainNode', 'IIRFilterNode', 'OfflineAudioContext',
  'OscillatorNode', 'PannerNode', 'PeriodicWave', 'StereoPannerNode', 'WaveShaperNode',
] as const;

/** Contexts the quiet stand-in has handed out: a test can assert nothing real was opened. */
export const quietContextsCreated = { count: 0 };

/**
 * `new AudioContext()` from node-web-audio-api is a REAL-TIME context: it opens
 * the machine's output device. Tone.js builds its default context at import
 * (`Transport = getContext().transport`), so any test that installs the real
 * globals and imports Tone opened the speakers (2026-10-08: the owner heard it
 * in a meeting). Every realtime constructor is a context that renders nothing
 * and cannot reach a device: an OfflineAudioContext that is never rendered.
 * Rendering is always done on an explicit OfflineAudioContext.
 */
function blockRealtimeAudio(): void {
  const Offline = (webAudio as unknown as { OfflineAudioContext: new (c: number, n: number, sr: number) => object }).OfflineAudioContext;
  class QuietContext extends (Offline as unknown as new (c: number, n: number, sr: number) => object) {
    constructor(options?: { sampleRate?: number }) {
      // Proof switch: with this set, any code that reaches for a realtime context fails loudly instead of making one.
      if (process.env.AUDIO_CONTEXT_THROWS === '1') throw new Error('a realtime AudioContext was requested');
      super(2, 48000, options?.sampleRate ?? 48000);
      quietContextsCreated.count++;
    }
  }
  const g = globalThis as unknown as Record<string, unknown> & { window?: Record<string, unknown> };
  for (const name of ['AudioContext', 'webkitAudioContext']) {
    g[name] = QuietContext;
    if (g.window) g.window[name] = QuietContext;
  }
}

/**
 * node-web-audio-api's `AudioBuffer.getChannelData` returns a Float32Array over memory the AudioBuffer owns, and
 * the array does not keep its owner alive: `(await ctx.startRendering()).getChannelData(0)` keeps only the array,
 * the garbage collector frees the buffer, and the array then reads freed memory - other data, NaN runs (the
 * scratchNullsTheDemo "NaN" flake, 2026-10-13: a dropped buffer read back changed in 5 of 20 renders once a GC
 * ran; held, 0 of 20). Every array handed out holds its AudioBuffer for as long as the array lives.
 */
const channelDataOwners = new WeakMap<object, object>();
let channelDataPinned = false;
function pinChannelDataOwners(): void {
  if (channelDataPinned) return;
  channelDataPinned = true;
  const proto = (webAudio as unknown as { AudioBuffer: { prototype: { getChannelData(ch: number): Float32Array } } }).AudioBuffer.prototype;
  const original = proto.getChannelData;
  proto.getChannelData = function getChannelData(this: object, ch: number): Float32Array {
    const data = original.call(this, ch);
    channelDataOwners.set(data, this);
    return data;
  };
}

/**
 * node-web-audio-api 2.2.0: an AnalyserNode created after the last `connect` makes the whole offline render silent,
 * connected or not (osc -> gain -> destination, then `createAnalyser()`: peak 0; the master FX chain read -240 dB that
 * way, 2026-12-24). Browsers do not do this. One connect after it cures the render, so every render starts with one,
 * undone at once: the graph is unchanged.
 */
let analyserSilenceCured = false;
function cureSilenceAfterLooseAnalyser(): void {
  if (analyserSilenceCured) return;
  analyserSilenceCured = true;
  const proto = (webAudio as unknown as { OfflineAudioContext: { prototype: OfflineAudioContext } }).OfflineAudioContext.prototype;
  const original = proto.startRendering;
  proto.startRendering = function startRendering(this: OfflineAudioContext): Promise<AudioBuffer> {
    const nudge = this.createGain();
    nudge.connect(this.destination);
    nudge.disconnect();
    return original.call(this);
  };
}

/**
 * node-web-audio-api runs `suspend()` and `startRendering()` as separate futures, and rendering can overtake a suspend
 * issued before it: "cannot suspend when rendering has already started". One runtime worker only makes that rare
 * (16 of 8000 renders, 2026-12-25). Waiting for a one-sample render of another context lets the suspends register
 * first: 0 of 8000. A context without a suspend renders at once, as before.
 */
let suspendOrderKept = false;
function keepSuspendBeforeRendering(): void {
  if (suspendOrderKept) return;
  suspendOrderKept = true;
  const Offline = (webAudio as unknown as { OfflineAudioContext: typeof OfflineAudioContext }).OfflineAudioContext;
  const proto = Offline.prototype;
  const { suspend, startRendering } = proto;
  const suspending = new WeakSet<OfflineAudioContext>();
  proto.suspend = function (this: OfflineAudioContext, when: number): Promise<void> {
    suspending.add(this);
    return suspend.call(this, when);
  };
  proto.startRendering = async function (this: OfflineAudioContext): Promise<AudioBuffer> {
    if (suspending.has(this)) await startRendering.call(new Offline(1, 1, 48000));
    return startRendering.call(this);
  };
}

export function installRealWebAudio(): void {
  pinChannelDataOwners();
  cureSilenceAfterLooseAnalyser();
  keepSuspendBeforeRendering();
  const g = globalThis as unknown as Record<string, unknown>;
  const src = webAudio as unknown as Record<string, unknown>;
  for (const name of GLOBALS) {
    if (src[name]) g[name] = src[name];
  }
  // standardized-audio-context (inside Tone) reads the native constructors off
  // `window`, which the node test environment does not have.
  if (typeof g.window !== 'object' || !g.window) g.window = globalThis;
  if (typeof g.window === 'object' && g.window) {
    for (const name of GLOBALS) (g.window as Record<string, unknown>)[name] = src[name];
  }
  blockRealtimeAudio();
}

/**
 * Lets the app's engines start on an offline context before it renders. An engine resumes its context, or waits for
 * state `running`, before it loads its worklet; `resume()` on an offline context that has not started never settles
 * in node-web-audio-api, so Furnace never got a chip and every render of it was silent (2026-12-24). The context reads
 * as running, and `resume()` from an engine does nothing. Returns the real resume, for the test's own suspended steps.
 */
export function letEnginesStart(ctx: OfflineAudioContext): () => Promise<void> {
  const resumeRender = ctx.resume.bind(ctx);
  Object.defineProperty(ctx, 'state', { configurable: true, get: () => 'running' });
  ctx.resume = async () => {};
  return resumeRender;
}

/**
 * Seeded randomness for every worklet scope. Processors that model analogue
 * scatter seed their noise from `std::random_device`, which Emscripten draws
 * from `crypto.getRandomValues` (the Aelapse spring does): right for the
 * instrument, but it made two identical renders differ by 2 dB.
 */
const DETERMINISTIC_PRELUDE = `{
  let s = 0x2545f491;
  const next = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
  Math.random = next;
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: {
    getRandomValues(a) { for (let i = 0; i < a.length; i++) a[i] = (next() * 256) | 0; return a; },
  } });
  // The worklet thread has a node \`process\`; Emscripten glue would take its Node path (require). Web path, as in the page.
  if (globalThis.process) globalThis.process.type = 'renderer';
}
`;

const WORKLET_DIR_PREFIX = 'devilbox-worklets-';
const OWNER_FILE = '.owner';

/**
 * Removes worklet copy directories left by test processes that have exited:
 * one whose owner pid is gone, or an ownerless one (older format) over an hour
 * old. Vitest workers end without running `exit` handlers, and every one used
 * to leave its directory behind (531 in TMPDIR on 2026-10-20).
 */
export function pruneStaleWorkletDirs(base = tmpdir()): void {
  let names: string[];
  try { names = readdirSync(base); } catch { return; }
  for (const name of names) {
    if (!name.startsWith(WORKLET_DIR_PREFIX)) continue;
    const dir = join(base, name);
    let stale: boolean;
    try {
      const pid = Number(readFileSync(join(dir, OWNER_FILE), 'utf8'));
      try { process.kill(pid, 0); stale = false; } catch (e) { stale = (e as NodeJS.ErrnoException).code === 'ESRCH'; }
    } catch {
      try { stale = Date.now() - statSync(dir).mtimeMs > 3600_000; } catch { continue; }
    }
    if (stale) rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * A worklet module's relative ES imports (`from '../shared/timedEventQueue.js'`)
 * resolve against the copy in `outDir`, so the imported files go there too,
 * at the same relative place; without them the module fails to load and its
 * processor is never registered. A bare `import './x.js'` counts too: missing
 * it kept every deck's Key Lock stretcher (DeckKeyLock.worklet.js) out of tests.
 */
function copyRelativeImports(source: string, rel: string, root: string, outDir: string): void {
  for (const m of source.matchAll(/\b(?:from|import)\s+['"](\.{1,2}\/[^'"]+)['"]/g)) {
    const dep = join(dirname(rel), m[1]);
    const out = join(outDir, dep);
    if (existsSync(out)) continue;
    const depSource = readFileSync(join(root, 'public', dep), 'utf8');
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, depSource);
    copyRelativeImports(depSource, dep, root, outDir);
  }
}

const PAGE_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(?=\/)/;

/**
 * The page also imports a few main-thread modules by address
 * (`import('http://localhost/signalsmith-stretch/SignalsmithStretch.mjs')`),
 * which Node refuses. Answer those from `public/`, as the server does.
 */
function importPublicModules(root: string): void {
  registerHooks({
    resolve(specifier, context, next) {
      if (!PAGE_ORIGIN.test(specifier)) return next(specifier, context);
      const file = join(root, 'public', specifier.replace(PAGE_ORIGIN, '').split('?')[0]);
      return { url: pathToFileURL(file).href, shortCircuit: true };
    },
  });
}

/**
 * The app loads worklets by site path (`/worklets/x.worklet.js`), which the
 * dev server serves out of `public/`. Load those files from disk instead, with
 * the seeded prelude in front, so the real processors run (not their
 * passthrough fallbacks) and run the same way every time.
 */
export function resolveWorkletsFromPublic(root = process.cwd()): void {
  const proto = (webAudio as unknown as { AudioWorklet: { prototype: { addModule(url: string): Promise<void> } } }).AudioWorklet.prototype;
  const original = proto.addModule;
  if ((original as { _public?: boolean })._public) return;
  importPublicModules(root);
  pruneStaleWorkletDirs();
  const outDir = mkdtempSync(join(tmpdir(), WORKLET_DIR_PREFIX));
  writeFileSync(join(outDir, OWNER_FILE), String(process.pid));
  // One directory per test process. The exit hook does not fire in vitest
  // workers, so pruneStaleWorkletDirs is what actually bounds the count.
  process.on('exit', () => rmSync(outDir, { recursive: true, force: true }));
  const patched = function (this: unknown, url: string): Promise<void> {
    // Tone.js registers its processors (comb filter, bit crusher) from a Blob URL.
    if (typeof url === 'string' && url.startsWith('blob:')) {
      const blob = resolveObjectURL(url);
      if (!blob) return Promise.reject(new Error(`unknown worklet blob ${url}`));
      return track(blob.text().then((source) => {
        const out = join(outDir, `blob-${url.slice(url.lastIndexOf('/') + 1)}.js`);
        writeFileSync(out, DETERMINISTIC_PRELUDE + source);
        return original.call(this, out);
      }), url);
    }
    // An engine may ask with the page's origin in front (CalfMono does): the same file.
    const path = typeof url === 'string' ? url.replace(PAGE_ORIGIN, '') : url;
    if (typeof path !== 'string' || !path.startsWith('/')) return track(original.call(this, url), String(url));
    const rel = path.split('?')[0];
    const source = readFileSync(join(root, 'public', rel), 'utf8');
    const out = join(outDir, rel);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, DETERMINISTIC_PRELUDE + source);
    copyRelativeImports(source, rel, root, outDir);
    return track(original.call(this, out), rel);
  };
  (patched as { _public?: boolean })._public = true;
  proto.addModule = patched;
}

/**
 * Serve the app's `public/` files to `fetch`. WASM effects fetch their `.js`
 * glue and `.wasm` by site path; under happy-dom that resolves against
 * localhost:3000, nothing answers, and every effect stays on its passthrough.
 */
export function servePublicToFetch(root = process.cwd()): void {
  const g = globalThis as unknown as { fetch: typeof fetch; window?: { fetch: typeof fetch } };
  const original = g.fetch;
  if ((original as { _public?: boolean })._public) return;
  const patched = ((input: RequestInfo | URL, init?: RequestInit) => track(serve(input, init), String(input instanceof Request ? input.url : input))) as typeof fetch;
  const serve = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    // Node's fetch refuses blob: links; a browser reads them.
    const blob = raw.startsWith('blob:') ? resolveObjectURL(raw) : undefined;
    if (blob) return new Response(await blob.arrayBuffer(), { status: 200, headers: { 'content-type': blob.type } });
    const url = new URL(raw, 'http://localhost:3000');
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
      const body = await readFile(join(root, 'public', decodeURIComponent(url.pathname)));
      const type = url.pathname.endsWith('.wasm') ? 'application/wasm' : 'text/javascript';
      return new Response(body, { status: 200, headers: { 'content-type': type } });
    }
    return original(input, init);
  };
  (patched as { _public?: boolean })._public = true;
  g.fetch = patched;
  if (g.window) g.window.fetch = patched;
}
