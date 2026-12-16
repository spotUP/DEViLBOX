/**
 * A DUB-1 synth disposed while its async initialize() still awaits the worklet module and the WASM must not
 * create its engine afterwards: that node has no owner, nothing ever posts 'dispose' to it, and the keepalive
 * makes it render forever (measured 2026-12-16: 27 engines processed for 9 live synths, 133 ms/s of audio thread).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const created: Array<{ port: { postMessage: ReturnType<typeof vi.fn> } }> = [];

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({
    sampleRate: 48000,
    createGain: () => ({ connect: vi.fn(), disconnect: vi.fn() }),
    audioWorklet: { addModule: () => Promise.resolve() },
  }),
  noteToMidi: () => 60,
}));
vi.mock('@engine/audio/workletKeepalive', () => ({ connectKeepalive: vi.fn() }));

import { Fm1DubSynth } from '../Fm1DubSynth';

describe('Fm1DubSynth dispose during initialize', () => {
  beforeEach(() => {
    created.length = 0;
    vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8), text: async () => '' }));
    vi.stubGlobal('AudioWorkletNode', class {
      port = { postMessage: vi.fn(), onmessage: null };
      connect = vi.fn();
      disconnect = vi.fn();
      constructor() { created.push(this); }
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('creates no engine when disposed before the WASM arrived', async () => {
    const synth = new Fm1DubSynth();
    synth.dispose();
    await synth.ensureInitialized();
    expect(created).toHaveLength(0);
  });

  it('still creates the engine and disposes it when disposed after initialize', async () => {
    const synth = new Fm1DubSynth();
    await synth.ensureInitialized();
    expect(created).toHaveLength(1);
    synth.dispose();
    expect(created[0].port.postMessage).toHaveBeenCalledWith({ type: 'dispose' });
  });
});
