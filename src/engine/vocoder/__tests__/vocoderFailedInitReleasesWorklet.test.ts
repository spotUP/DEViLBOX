/**
 * 2026-12-10: a Vocoder whose worklet failed to instantiate its Wasm (out of
 * memory) kept its AudioWorkletNode alive and never told the worklet to drop
 * the instance, so each failed attempt held its memory. A failed init must be
 * terminal: dispose posted to the worklet, node disconnected and released.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';

const nodes = vi.hoisted(() => [] as Array<{ posted: string[]; disconnected: boolean }>);

vi.mock('@engine/wasm/WASMSingletonBase', () => ({
  createWASMAssetsCache: () => ({ wasmBinary: null, jsCode: null, loadedContexts: new WeakSet(), initPromises: new WeakMap() }),
  loadWASMAssets: async (_ctx: unknown, cache: { wasmBinary: ArrayBuffer | null }) => { cache.wasmBinary = new ArrayBuffer(8); },
}));

beforeAll(() => {
  class FakeWorkletNode {
    record = { posted: [] as string[], disconnected: false };
    port = {
      onmessage: null as ((e: { data: unknown }) => void) | null,
      postMessage: (msg: { type: string }) => {
        this.record.posted.push(msg.type);
        if (msg.type === 'init') {
          queueMicrotask(() => this.port.onmessage?.({ data: { type: 'error', message: 'Out of memory: Cannot allocate Wasm memory for new instance' } }));
        }
      },
    };
    constructor() { nodes.push(this.record); }
    disconnect() { this.record.disconnected = true; }
  }
  vi.stubGlobal('AudioWorkletNode', FakeWorkletNode);
});

import { VocoderCore } from '../VocoderCore';

describe('VocoderCore failed init', () => {
  it('disposes the worklet and releases the node', async () => {
    const core = new VocoderCore({ sampleRate: 48000 } as AudioContext);
    await expect(core.init()).rejects.toThrow(/Out of memory/);
    expect(nodes).toHaveLength(1);
    expect(nodes[0].posted).toContain('dispose');
    expect(nodes[0].disconnected).toBe(true);
    expect(core.node).toBeNull();
    expect(core.isReady).toBe(false);
  });
});
