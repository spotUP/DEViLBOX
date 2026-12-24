/**
 * Owner, 2026-12-23: "the effects needs to be optimized we need to fix the root issue". One Tone.Reverb took about 4 %
 * of the audio thread (Chrome's ConvolverNode plus a crossfade of eight nodes), so five of them were half of a song's
 * effect cost. The reverb now convolves and mixes in one worklet (public/convolver). It must sound as Tone.Reverb does
 * with the same response, and rest when nothing is left to hear.
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { installRealWebAudio, realDelay, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';

let Tone: typeof import('tone');
let lean: typeof import('@/engine/effects/leanReverb');

beforeAll(async () => {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  servePublicToFetch();
  Tone = await import('tone');
  lean = await import('@/engine/effects/leanReverb');
}, 300000);
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const RATE = 48000;
const dB = (level: number) => 20 * Math.log10(Math.max(level, 1e-12));

function seeded(seed = 1): () => number {
  return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
}

type Reverb = InstanceType<typeof import('tone').Reverb>;
interface Setting { decay: number; preDelay: number; wet: number; wetPathGain?: number }

/** Renders noise through Tone.Reverb (channels 2, 3) and through ours (channels 0, 1), both with the same response. */
async function both(setting: Setting, seconds: number, kernelIsBroken = false): Promise<{ difference: number; level: number; shape: number; inWorklet: boolean }> {
  const raw = new OfflineAudioContext(4, RATE * seconds, RATE);
  const outer = Tone.getContext();
  Tone.setContext(new Tone.OfflineContext(raw));
  try {
    const { wetPathGain = 1, ...options } = setting;
    // Tone.Reverb draws its response from Math.random: the same draws give both the same response.
    const draw = (make: () => Reverb): Reverb => {
      vi.spyOn(Math, 'random').mockImplementation(seeded(7));
      return make();
    };
    await draw(() => new Tone.Reverb(options)).ready; // fills Tone's noise cache, which draws too
    const theirs = draw(() => new Tone.Reverb(options));
    await theirs.ready;
    const ours = draw(() => lean.createReverb(options));
    // As EffectFactory does: the calibration is set right after the effect is made.
    (ours as unknown as { setWetPathGain(gain: number): void }).setWetPathGain(wetPathGain);
    await ours.ready;
    if (kernelIsBroken) {
      // The processor reports its failure from the audio thread.
      for (let i = 0; i < 200 && !(ours as unknown as { _convolver: { buffer: unknown } })._convolver.buffer; i++) await realDelay(25);
    }
    vi.restoreAllMocks();
    const calibration = raw.createGain();
    calibration.gain.value = wetPathGain;
    const inner = theirs as unknown as { effectReturn: InstanceType<typeof Tone.Gain>; _dryWet: { b: InstanceType<typeof Tone.Gain> } };
    inner.effectReturn.disconnect(inner._dryWet.b);
    Tone.connect(inner.effectReturn, calibration);
    Tone.connect(calibration, inner._dryWet.b);

    const noise = raw.createBuffer(2, RATE, RATE);
    const random = seeded(3);
    for (const c of [0, 1]) noise.getChannelData(c).forEach((_, i, d) => { d[i] = random() - 0.5; });
    const source = new AudioBufferSourceNode(raw, { buffer: noise });
    const merger = raw.createChannelMerger(4);
    [ours, theirs].forEach((reverb, at) => {
      const splitter = raw.createChannelSplitter(2);
      Tone.connect(source, reverb);
      Tone.connect(reverb, splitter);
      splitter.connect(merger, 0, at * 2);
      splitter.connect(merger, 1, at * 2 + 1);
    });
    merger.connect(raw.destination);
    source.start();
    const rendered = await raw.startRendering();
    let peak = 0;
    let apart = 0;
    // After the source has ended only the reverb sounds: its level and its shape are told apart there.
    let ab = 0;
    let bb = 0;
    for (const c of [0, 1]) {
      const a = rendered.getChannelData(c);
      const b = rendered.getChannelData(c + 2);
      for (let i = 0; i < a.length; i++) {
        peak = Math.max(peak, Math.abs(b[i]));
        apart = Math.max(apart, Math.abs(a[i] - b[i]));
        if (i > RATE + 128) { ab += a[i] * b[i]; bb += b[i] * b[i]; }
      }
    }
    const level = ab / bb;
    let shape = 0;
    for (const c of [0, 1]) {
      const a = rendered.getChannelData(c);
      const b = rendered.getChannelData(c + 2);
      for (let i = RATE + 129; i < a.length; i++) shape = Math.max(shape, Math.abs(a[i] - level * b[i]));
    }
    expect(peak).toBeGreaterThan(0.01);
    const inWorklet = (ours as unknown as { _convolver: { buffer: unknown } })._convolver.buffer === null;
    console.log(`reverb ${JSON.stringify(setting)}: difference ${dB(apart / peak).toFixed(1)} dB, wet level ${dB(level).toFixed(5)} dB, shape ${dB(shape / peak).toFixed(1)} dB`);
    return { difference: dB(apart / peak), level: dB(level), shape: dB(shape / peak), inWorklet };
  } finally {
    Tone.setContext(outer);
  }
}

describe('the reverb effect', () => {
  it.each<Setting>([
    { decay: 2, preDelay: 0.02, wet: 0.24 },
    { decay: 0.9, preDelay: 0.01, wet: 0.1 },
    { decay: 3.2, preDelay: 0.03, wet: 0.46 },
    { decay: 0.4, preDelay: 0.003, wet: 1, wetPathGain: 1.26 },
  ])('sounds as Tone.Reverb with the same response: %o', async (setting) => {
    const { difference, level, shape, inWorklet } = await both(setting, 3);
    expect(inWorklet).toBe(true);
    // ConvolverNode sums the power of its response in single precision, so its level is exact to about 0.001 dB only.
    expect(Math.abs(level)).toBeLessThan(0.001);
    expect(shape).toBeLessThan(-90);
    expect(difference).toBeLessThan(-80);
  }, 120000);
});

/** Every reverb node made from here on, with its options changed by `change` first. */
function watchReverbNodes(change: (options: AudioWorkletNodeOptions) => void = () => {}): { made: number } {
  const seen = { made: 0 };
  vi.stubGlobal('AudioWorkletNode', new Proxy(AudioWorkletNode, {
    construct(target, args: [BaseAudioContext, string, AudioWorkletNodeOptions], newTarget) {
      if (args[1] === 'convolution-reverb') { change(args[2]); seen.made++; }
      return Reflect.construct(target, args, newTarget) as object;
    },
  }));
  return seen;
}

describe('a reverb whose worklet cannot run', () => {
  const setting: Setting = { decay: 0.9, preDelay: 0.01, wet: 0.4, wetPathGain: 1.26 };

  it('still sounds the same when the processor dies on its kernel', async () => {
    const seen = watchReverbNodes((options) => { (options.processorOptions as { wasm: ArrayBuffer }).wasm = new ArrayBuffer(8); });
    const { difference, inWorklet } = await both(setting, 3, true);
    expect(seen.made).toBe(1);
    expect(inWorklet).toBe(false);
    expect(difference).toBeLessThan(-80);
  }, 120000);

  it('still sounds the same when the node cannot be made', async () => {
    watchReverbNodes(() => { throw new Error('no worklet here'); });
    const { difference, inWorklet } = await both(setting, 3);
    expect(inWorklet).toBe(false);
    expect(difference).toBeLessThan(-80);
  }, 120000);
});

// The offline song tools and tests render effect chains through this rig (src/test/audio/masterChainRig.ts).
describe('a chain with a Reverb in the Node offline rig', () => {
  it('renders the tail, from the worklet', async () => {
    const { renderChain, rmsDb } = await import('@/test/audio/masterChainRig');
    const burst = new Float32Array(RATE * 2);
    for (let i = 0; i < RATE / 10; i++) burst[i] = 0.5 * Math.sin(i / 10);
    const outer = Tone.getContext();
    try {
      await renderChain(null, burst); // the rig's first render installs Web Audio again, over the watch
      const seen = watchReverbNodes();
      const [left] = await renderChain([{ category: 'tonejs', type: 'Reverb', wet: 40, parameters: { decay: 2, preDelay: 0.01 } }], burst);
      expect(seen.made).toBe(1);
      expect(rmsDb(left, RATE / 5, RATE / 2)).toBeGreaterThan(-60);
    } finally {
      Tone.setContext(outer);
    }
  }, 120000);
});

describe('the reverb processor', () => {
  interface Processor { process(inputs: Float32Array[][], outputs: Float32Array[][], parameters: { wet: Float32Array }): boolean; port: { onmessage: ((e: { data: unknown }) => void) | null } }

  function processor(length: number): Processor {
    let made: (new (options: unknown) => Processor) | null = null;
    class Base { port = { onmessage: null }; }
    const source = readFileSync(join(process.cwd(), 'public/convolver/Convolver.worklet.js'), 'utf8');
    new Function('AudioWorkletProcessor', 'registerProcessor', source)(Base, (_name: string, cls: new (options: unknown) => Processor) => { made = cls; });
    const wasm = readFileSync(join(process.cwd(), 'public/convolver/Convolver.wasm'));
    const response = Float32Array.from({ length }, (_, i) => (i % 2 ? 0.5 : -0.5));
    return new made!({ processorOptions: { wasm, left: response, right: response, wetGain: 1 } });
  }

  const block = (value: number) => [new Float32Array(128).fill(value), new Float32Array(128).fill(value)];
  const wet = { wet: new Float32Array([1]) };

  it('rests once its input and its tail are silent, and not before', () => {
    const length = 20000;
    const p = processor(length);
    const out = block(0);
    expect(p.process([block(0.5)], [out], wet)).toBe(true);
    let blocks = 0;
    let lastSound = 0;
    while (p.process([[]], [out], wet)) {
      blocks++;
      if (out[0].some((v) => v !== 0)) lastSound = blocks;
      expect(blocks).toBeLessThan(1000);
    }
    // The tail is heard to its end, and the node stops within half a second after it.
    expect(lastSound).toBeGreaterThanOrEqual(Math.floor(length / 128) - 1);
    expect(blocks).toBeLessThan(length / 128 + 200);
    // It wakes with its input.
    expect(p.process([block(0.5)], [out], wet)).toBe(true);
    expect(out[0].some((v) => v !== 0)).toBe(true);
  });

  it('rests on what an echo leaves far below hearing', () => {
    const p = processor(500);
    p.process([block(0.5)], [block(0)], wet);
    let blocks = 0;
    // -180 dBFS: a fading echo stays above exact zero for the better part of a minute.
    while (p.process([block(1e-9)], [block(0)], wet)) expect(++blocks).toBeLessThan(1000);
    // -120 dBFS still sounds.
    expect(p.process([block(1e-6)], [block(0)], wet)).toBe(true);
  });

  it('stops for good when its owner drops it', () => {
    const p = processor(500);
    p.port.onmessage!({ data: { type: 'dispose' } });
    expect(p.process([block(0.5)], [block(0)], wet)).toBe(false);
  });
});

describe('a convolution outside the reverb effect (club rooms, pad reverbs)', () => {
  const room = (raw: BaseAudioContext, seed: number) => {
    const random = seeded(seed);
    const buffer = raw.createBuffer(2, RATE * 0.8, RATE);
    for (const c of [0, 1]) buffer.getChannelData(c).forEach((_, i, d) => { d[i] = (random() - 0.5) * Math.exp(-i / (RATE * 0.1)); });
    return buffer;
  };

  it.each(['loaded', 'late', 'missing'])('sounds as a ConvolverNode, also after a change of room (kernel %s)', async (kernel) => {
    const loaded = kernel === 'loaded';
    const { createConvolution, loadKernel } = await import('@/engine/audio/convolution');
    const raw = new OfflineAudioContext(4, RATE * 2, RATE);
    if (loaded) expect(await loadKernel(raw)).not.toBeNull();
    if (kernel === 'missing') vi.spyOn(raw.audioWorklet, 'addModule').mockRejectedValue(new Error('no worklet here'));
    const nodes = watchReverbNodes();
    const native = vi.spyOn(raw, 'createConvolver');
    const ours = createConvolution(raw, room(raw, 5));
    expect(native).toHaveBeenCalledTimes(loaded ? 0 : 1);
    ours.setResponse(room(raw, 9));
    await loadKernel(raw);
    await realDelay(200);
    expect(nodes.made).toBe(kernel === 'missing' ? 0 : 1);
    const theirs = raw.createConvolver();
    theirs.buffer = room(raw, 9);

    const random = seeded(3);
    const noise = raw.createBuffer(2, RATE, RATE);
    // The first blocks are silent: the worklet fades a new response in over two of them.
    for (const c of [0, 1]) noise.getChannelData(c).forEach((_, i, d) => { d[i] = i < 1024 ? 0 : random() - 0.5; });
    const source = new AudioBufferSourceNode(raw, { buffer: noise });
    const merger = raw.createChannelMerger(4);
    ([[ours.input, ours.output], [theirs, theirs]] as [AudioNode, AudioNode][]).forEach(([input, output], at) => {
      const splitter = raw.createChannelSplitter(2);
      source.connect(input);
      output.connect(splitter);
      splitter.connect(merger, 0, at * 2);
      splitter.connect(merger, 1, at * 2 + 1);
    });
    merger.connect(raw.destination);
    source.start();
    const rendered = await raw.startRendering();
    let peak = 0;
    let apart = 0;
    for (const c of [0, 1]) {
      const a = rendered.getChannelData(c);
      const b = rendered.getChannelData(c + 2);
      for (let i = 0; i < a.length; i++) {
        peak = Math.max(peak, Math.abs(b[i]));
        apart = Math.max(apart, Math.abs(a[i] - b[i]));
      }
    }
    console.log(`convolution, kernel ${kernel}: difference ${dB(apart / peak).toFixed(1)} dB`);
    expect(peak).toBeGreaterThan(0.001);
    expect(dB(apart / peak)).toBeLessThan(-75);
    ours.dispose();
  }, 60000);
});
