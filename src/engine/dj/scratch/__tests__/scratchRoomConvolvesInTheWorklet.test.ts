/**
 * Every DJ deck holds a scratch bus, and its room ran in Chrome's ConvolverNode, about ten times the cost of the shared
 * convolution worklet. The bus must reach the worklet although a deck is built before the kernel has loaded, sound as it
 * did, and leave no processor behind.
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { installRealWebAudio, realDelay, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';

const RATE = 48000;
let createScratchBus: typeof import('../scratchBus').createScratchBus;
let createScratchRoomIR: typeof import('../scratchBus').createScratchRoomIR;
let loadKernel: typeof import('@/engine/audio/convolution').loadKernel;

beforeAll(async () => {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  servePublicToFetch();
  ({ createScratchBus, createScratchRoomIR } = await import('../scratchBus'));
  ({ loadKernel } = await import('@/engine/audio/convolution'));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function watchWorklets(): AudioWorkletNode[] {
  const made: AudioWorkletNode[] = [];
  vi.stubGlobal('AudioWorkletNode', new Proxy(AudioWorkletNode, {
    construct(target, args, newTarget) {
      const node = Reflect.construct(target, args, newTarget) as AudioWorkletNode;
      made.push(node);
      return node;
    },
  }));
  return made;
}

/** Half a second of noise through a deck's bus. `browserNode`: the room is a bare ConvolverNode, as before the worklet. */
async function render(browserNode: boolean): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(2, RATE * 1.5, RATE);
  const made = watchWorklets();
  if (browserNode) {
    const room = ctx.createConvolver();
    room.buffer = createScratchRoomIR(ctx);
    vi.spyOn(ctx, 'createConvolver').mockReturnValue(room);
    vi.spyOn(ctx.audioWorklet, 'addModule').mockRejectedValue(new Error('no worklet here'));
  }
  const bus = createScratchBus(ctx, ctx.destination, { wetOnly: true });
  await loadKernel(ctx);
  await realDelay(200);
  expect(made.length).toBe(browserNode ? 0 : 1);
  const noise = ctx.createBuffer(1, RATE / 2, RATE);
  let seed = 7;
  noise.getChannelData(0).forEach((_, i, d) => { seed = (seed * 16807) % 2147483647; d[i] = i < 1024 ? 0 : seed / 2147483647 - 0.5; });
  const source = ctx.createBufferSource();
  source.buffer = noise;
  source.connect(bus.input);
  source.start();
  const out = (await ctx.startRendering()).getChannelData(0);
  vi.unstubAllGlobals();
  return out;
}

describe('the room of a deck\'s scratch bus', () => {
  it('sounds the same from the worklet as from the browser\'s convolver', async () => {
    const before = await render(true);
    const now = await render(false);
    let peak = 0, apart = 0, energyBefore = 0, energyNow = 0;
    for (let i = 0; i < before.length; i++) {
      peak = Math.max(peak, Math.abs(before[i]!));
      apart = Math.max(apart, Math.abs(now[i]! - before[i]!));
      energyBefore += before[i]! ** 2;
      energyNow += now[i]! ** 2;
    }
    const level = 10 * Math.log10(energyNow / energyBefore);
    const difference = 20 * Math.log10(Math.max(apart, 1e-12) / peak);
    console.log(`scratch room: level ${level.toFixed(5)} dB, difference ${difference.toFixed(1)} dB`);
    expect(peak).toBeGreaterThan(0.01);
    expect(Math.abs(level)).toBeLessThan(0.001);
    expect(difference).toBeLessThan(-75);
  }, 60000);

  it('ends its processor when the bus goes, and makes none for a bus that went before the kernel came', async () => {
    const made = watchWorklets();
    const ctx = new OfflineAudioContext(2, 128, RATE);
    const early = createScratchBus(ctx, ctx.destination, { wetOnly: true });
    early.dispose();
    await loadKernel(ctx);
    await realDelay(50);
    expect(made.length).toBe(0);
    const bus = createScratchBus(ctx, ctx.destination, { wetOnly: true });
    expect(made.length).toBe(1);
    const post = vi.spyOn(made[0]!.port, 'postMessage');
    bus.dispose();
    expect(post).toHaveBeenCalledWith({ type: 'dispose' });
  }, 60000);
});
