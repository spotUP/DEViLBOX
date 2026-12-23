/**
 * The X/Y pad rendered offline with its real nodes (realPadDeps: registry effects, worklets, WASM),
 * one pad per lane, all in one context so the effects load once. Nothing reaches a device.
 */
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch, audioLoadsSettled, realDelay } from '@/test/audio/realWebAudio';
import type { PadSlot } from '@/lib/xypad/padPrograms';
import type { XyPadEngine } from '../XyPadEngine';

export const RATE = 48000;
export interface Lane { slots: PadSlot[]; x: number; y: number }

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
    return String(input).endsWith('RETapeEcho.js') ? new Response(`var process;\n${await response.text()}`, { status: 200 }) : response;
  };
  patched._public = true; // servePublicToFetch leaves a marked fetch alone
  globalThis.fetch = patched;
}
let setCurve: (node: WaveShaperNode, curve: Float32Array | null) => void = () => {};
function settleCurves(): void {
  for (const [node, curve] of curves) setCurve(node, curve);
  curves.clear();
}

export interface Render { out: Float32Array[]; errors: string[] }

/** Each lane plays `music`, is touched at `touchAt` seconds and let go at `letGoAt` (default: never). */
export async function renderPads(lanes: Lane[], music: Float32Array, touchAt: number, letGoAt?: number): Promise<Render> {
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
  for (const [i, lane] of lanes.entries()) {
    const pad = new Engine(deps);
    await pad.setSlots(lane.slots);
    source.connect(pad.input);
    const left = ctx.createChannelSplitter(2);
    pad.output.connect(left);
    left.connect(merger, 0, i);
    pads.push(pad);
  }
  await audioLoadsSettled(400, 20000);
  await realDelay(1000); // a WASM worklet answers 'ready' and the effect splices it in
  const at = (seconds: number, act: (pad: XyPadEngine, lane: Lane) => void): void => {
    void ctx.suspend(seconds).then(async () => {
      pads.forEach((pad, i) => act(pad, lanes[i]));
      settleCurves();
      await realDelay(80); // the message ports are asynchronous, the render is not real time
      void ctx.resume();
    });
  };
  at(touchAt, (pad, lane) => pad.down(lane.x, lane.y));
  if (letGoAt !== undefined) at(letGoAt, (pad) => pad.up());
  source.start();
  const rendered = await ctx.startRendering();
  const out = lanes.map((_, i) => rendered.getChannelData(i).slice());
  for (const pad of pads) pad.dispose();
  return { out, errors };
}
