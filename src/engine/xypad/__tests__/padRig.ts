/**
 * The X/Y pad rendered offline with its real nodes (realPadDeps: registry effects, worklets, WASM),
 * one pad per lane, all in one context so the effects load once. Nothing reaches a device.
 */
import { seededRng } from '@/lib/dub/simulator';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch, audioLoadsSettled, realDelay } from '@/test/audio/realWebAudio';
import { getPadProgram, type PadSlot } from '@/lib/xypad/padPrograms';
import type { XyPadEngine } from '../XyPadEngine';

export const RATE = 48000;
/** `space`: the pad's Space, 0 when left out (the bare effects). `moveTo`: where the touch jumps at `moveAt`. */
export interface Lane { slots: PadSlot[]; x: number; y: number; space?: number; moveTo?: readonly [x: number, y: number];
  /** Where the touch is at a time, for a drag: `moveAt` then holds the times of its steps. */
  path?: (seconds: number) => readonly [x: number, y: number] }

export const padSlot = (program: string, depth = 1): PadSlot => ({ on: true, program, depth, axes: 'normal' });

/**
 * What the offline renderer lacks next to a browser: Tone's own worklet nodes (it takes the class from
 * a wrapper that finds none here), a wave shaper whose curve can be set twice (the last one before the
 * sound counts here), and the tape echo's glue, which refuses a worklet thread that has node's `process`.
 */
let bridged = false;
const curves = new Map<WaveShaperNode, Float32Array | null>();
function bridgeToBrowser(Tone: typeof import('tone')): void {
  if (bridged) return;
  bridged = true;
  Tone.Context.prototype.createAudioWorkletNode = function (name, options) {
    return new AudioWorkletNode(this.rawContext as unknown as BaseAudioContext, name, options as AudioWorkletNodeOptions);
  };
  const native = Object.getOwnPropertyDescriptor(WaveShaperNode.prototype, 'curve')!;
  setCurve = (node, curve) => native.set!.call(node, curve);
  Object.defineProperty(WaveShaperNode.prototype, 'curve', {
    configurable: true,
    get(this: WaveShaperNode) { return curves.get(this) ?? null; },
    set(this: WaveShaperNode, curve: Float32Array | null) { curves.set(this, curve); },
  });
  const load = globalThis.fetch;
  const patched: typeof fetch & { _public?: boolean } = async (input, init) => {
    const response = await load(input, init);
    return String(input).endsWith('RE201.js') ? new Response(`var process;\n${await response.text()}`, { status: 200 }) : response;
  };
  patched._public = true; // servePublicToFetch leaves a marked fetch alone
  globalThis.fetch = patched;
}
let setCurve: (node: WaveShaperNode, curve: Float32Array | null) => void = () => {};
const settled = new WeakSet<WaveShaperNode>();
function settleCurves(): void {
  for (const [node, curve] of curves) {
    // shortcut: the offline renderer takes a curve once, so a later one (a move while touched) is
    // dropped and the first stays; upgrade when the renderer allows a second curve
    if (settled.has(node)) continue;
    settled.add(node);
    setCurve(node, curve);
  }
  curves.clear();
}

export interface Render { out: Float32Array[]; errors: string[] }

/** Each lane plays `music`, is touched at `touchAt` seconds and let go at `letGoAt` (default: never). */
export async function renderPads(lanes: Lane[], music: Float32Array, touchAt: number, letGoAt?: number, moveAt?: number | readonly number[]): Promise<Render> {
  // An offline context has at most 32 channels, and a lane is one channel.
  const all: Render = { out: [], errors: [] };
  for (let i = 0; i < lanes.length; i += 32) {
    const part = await renderLanes(lanes.slice(i, i + 32), music, touchAt, letGoAt, moveAt);
    all.out.push(...part.out);
    all.errors.push(...part.errors);
  }
  return all;
}

async function renderLanes(lanes: Lane[], music: Float32Array, touchAt: number, letGoAt?: number, moveAt?: number | readonly number[]): Promise<Render> {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  servePublicToFetch();
  const Tone = await import('tone');
  bridgeToBrowser(Tone);
  await import('@/engine/registry/effects');
  const { XyPadEngine: Engine } = await import('../XyPadEngine');
  const { realPadDeps } = await import('../padNodes');
  const ctx = new OfflineAudioContext(lanes.length, music.length, RATE);
  Tone.setContext(ctx as never);
  // Tone's offline clock stands at 0 unless Tone renders, so every Tone ramp would lie in the past and jump.
  Object.defineProperty(Tone.getContext(), 'currentTime', { get: () => ctx.currentTime });
  const errors: string[] = [];
  const deps = await realPadDeps((message) => errors.push(message));
  const buffer = ctx.createBuffer(2, music.length, RATE);
  buffer.copyToChannel(new Float32Array(music), 0);
  buffer.copyToChannel(new Float32Array(music), 1);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const merger = ctx.createChannelMerger(lanes.length);
  merger.connect(ctx.destination);
  const pads: XyPadEngine[] = [];
  // The tape echo draws its wow speed and the noise of its reverb by chance, which moves a level by up to 0.4 dB from
  // render to render. Every pad gets the same draws here. Never one constant: that is silence as reverb noise.
  const { random } = Math;
  try { for (const [i, lane] of lanes.entries()) {
    Math.random = seededRng(1);
    const pad = new Engine(deps);
    pad.setSpace(lane.space ?? 0);
    await pad.setSlots(lane.slots);
    source.connect(pad.input);
    const left = ctx.createChannelSplitter(2);
    pad.output.connect(left);
    left.connect(merger, 0, i);
    pads.push(pad);
  }
  await audioLoadsSettled(400, 20000); } finally { Math.random = random; }
  await realDelay(1000); // a WASM worklet answers 'ready' and the effect splices it in
  const at = (seconds: number, act: (pad: XyPadEngine, lane: Lane) => void): void => {
    void ctx.suspend(seconds).then(async () => {
      pads.forEach((pad, i) => act(pad, lanes[i]));
      settleCurves();
      await realDelay(80); // the message ports are asynchronous, the render is not real time
      void ctx.resume();
    });
  };
  // A lane with a bank program gets sound in its four banks before the touch: 1 and 2 two beats from
  // 0.1 s, 3 and 4 one beat from 0.35 s, all left stopped, so only the program plays them.
  const banked = (lane: Lane): boolean => lane.slots.some((slot) => getPadProgram(slot.program)?.worklet === 'xy-bank-player');
  if (lanes.some(banked) && touchAt >= 1.2) {
    const bank = (pad: XyPadEngine, lane: Lane, which: number[], act: string): void => {
      if (banked(lane)) for (const i of which) pad.banks?.post({ type: 'bank', bank: i, do: act, play: false });
    };
    at(0.1, (pad, lane) => bank(pad, lane, [0, 1], 'record'));
    at(0.35, (pad, lane) => bank(pad, lane, [2, 3], 'record'));
    at(0.9, (pad, lane) => bank(pad, lane, [0, 1, 2, 3], 'finish'));
  }
  at(touchAt, (pad, lane) => pad.down(lane.x, lane.y));
  for (const t of moveAt === undefined ? [] : [moveAt].flat() as number[]) {
    at(t, (pad, lane) => { const to = lane.path?.(t) ?? lane.moveTo; if (to) pad.move(to[0], to[1]); });
  }
  if (letGoAt !== undefined) at(letGoAt, (pad) => pad.up());
  source.start();
  const rendered = await ctx.startRendering();
  const out = lanes.map((_, i) => rendered.getChannelData(i).slice());
  for (const pad of pads) pad.dispose();
  return { out, errors };
}
