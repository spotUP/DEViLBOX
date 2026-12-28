/**
 * The V2 synth swallowed every error of its worklet load, and gave up for good after 5 s without audio (a shared song
 * before the first click) or 10 s without an answer (a slow phone).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setDevilboxAudioContext } from '@/utils/audio-context';
import { V2Synth } from '../V2Synth';

vi.mock('@engine/audio/workletKeepalive', () => ({ connectKeepalive: () => {} }));

const ports: Array<{ onmessage: ((e: { data: unknown }) => void) | null; sent: Array<{ type: string }> }> = [];
class FakeNode {
  port = { onmessage: null as ((e: { data: unknown }) => void) | null, sent: [] as Array<{ type: string }>, postMessage(m: { type: string }) { this.sent.push(m); } };
  context = { currentTime: 0 };
  constructor() { ports.push(this.port); }
  connect() { /* fake */ }
  disconnect() { /* fake */ }
}

function context(addModule: () => Promise<void>) {
  const ctx = { state: 'running', sampleRate: 48000, currentTime: 0, destination: {}, resume: async () => {}, audioWorklet: { addModule: vi.fn(addModule) }, createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {}, context: { currentTime: 0 } }) };
  setDevilboxAudioContext(ctx as unknown as AudioContext);
  return ctx;
}

beforeEach(() => {
  vi.useFakeTimers();
  ports.length = 0;
  vi.stubGlobal('AudioWorkletNode', FakeNode);
  vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4), text: async () => '' }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('V2Synth start', () => {
  it('tries a failed worklet load again, then reports it to whoever waits', async () => {
    const ctx = context(async () => { throw new Error('network'); });
    await expect(new V2Synth().ensureInitialized()).rejects.toThrow('network');
    expect(ctx.audioWorklet.addModule).toHaveBeenCalledTimes(2);
  });

  it('waits for the first click and for a slow answer, however long they take', async () => {
    const ctx = context(async () => {});
    ctx.state = 'suspended';
    const synth = new V2Synth();
    let state = 'waiting';
    synth.ensureInitialized().then(() => { state = 'ready'; }, () => { state = 'failed'; });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(state).toBe('waiting');
    ctx.state = 'running';
    await vi.advanceTimersByTimeAsync(60_000);
    expect(state).toBe('waiting');
    ports[0].onmessage!({ data: { type: 'ready' } });
    await vi.advanceTimersByTimeAsync(0);
    expect(state).toBe('ready');
    synth.triggerAttack('C3', 1, 1);
    expect(ports[0].sent.at(-1)!.type).toBe('noteOn');
  });
});
