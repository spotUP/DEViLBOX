/** The kit, the pool and the worker together, with the shipped TR-808 build: what the kit hands to the worklet are its hits. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ROOT } from '@/engine/__tests__/workletHarness';
import { TR808, TR808_HITS } from '../../lemus-tr808/machine';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe('the workers of the drum hits', () => {
  it('render every hit, plain and accented, with its variants', async () => {
    const page = globalThis as unknown as { onmessage: ((e: { data: unknown }) => unknown) | null; postMessage: unknown };
    let answer: (data: unknown) => void = () => undefined;
    vi.stubGlobal('self', globalThis);
    vi.stubGlobal('postMessage', (data: unknown) => { answer(data); });
    vi.stubGlobal('onmessage', null);
    await import('../hits/hits.worker');
    const handler = page.onmessage!;
    expect(handler).toBeTypeOf('function');
    // One worker, as on a machine with two cores: its answers come after the call, never inside it
    vi.stubGlobal('navigator', { hardwareConcurrency: 2 });
    vi.stubGlobal('Worker', class {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      postMessage(data: unknown) { setTimeout(() => { answer = (d) => { setTimeout(() => this.onmessage?.({ data: d }), 0); }; void handler({ data }); }, 0); }
      terminate() { /* nothing runs */ }
    });
    const { HitKit } = await import('../hits/HitKit');
    const posted: Array<{ hit: number; layer: number; samples: Float32Array }> = [];
    const kit = new HitKit('pool:1', TR808, { ...TR808_HITS, shipped: undefined }, 48000);
    const files = { js: readFileSync(resolve(ROOT, 'public/lemus/tr808.js'), 'utf8'), wasm: new Uint8Array(readFileSync(resolve(ROOT, 'public/lemus/tr808.wasm'))).buffer };
    const member = { post: (m: object) => { posted.push(m as (typeof posted)[number]); } };
    await kit.join(member, files, TR808.params.map((p) => p.def));
    expect(new Set(posted.map((p) => p.hit * 2 + p.layer)).size, 'ready with every first strike').toBe(TR808_HITS.hits.length * 2);
    const all = TR808_HITS.hits.reduce((n, h) => n + h.variants * 2, 0);
    await vi.waitFor(() => expect(posted.length).toBe(all), { timeout: 240_000, interval: 50 });
    for (const { hit, samples } of posted) expect(samples.reduce((top, v) => Math.max(top, Math.abs(v)), 0), `hit ${hit}`).toBeGreaterThan(1e-3);
    kit.leave(member);
    expect(kit.bytes).toBe(0);
  }, 300_000);
});
