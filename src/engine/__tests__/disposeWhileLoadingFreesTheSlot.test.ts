/**
 * An effect removed while its WASM still loads must not take an instance afterwards. Its cleanup has already run,
 * so nothing would free it: after 16 of them `eq8_create` failed and the DJ mixer's EQ did nothing (2026-12-23).
 * The Embind and heap-allocated effects have no such limit: there each one kept its memory for the whole session.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { inlineWorkletImports, ROOT } from './workletHarness';

type Processor = { handleMessage(e: unknown): Promise<void> };

const worklets = readdirSync(resolve(ROOT, 'public'), { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .flatMap((d) => readdirSync(resolve(ROOT, 'public', d.name)).filter((f) => f.endsWith('.worklet.js')).map((f) => ({ dir: d.name, file: f })))
  .map((w) => ({ ...w, source: readFileSync(resolve(ROOT, 'public', w.dir, w.file), 'utf8') }))
  .filter(({ source }) => source.includes('await getOrCreateModule('));

function start(source: string, dir: string): { proc: Processor; live: () => number; made: () => number } {
  let created = 0;
  let destroyed = 0;
  class Effect { constructor() { created++; } delete() { destroyed++; } initialize() { /* stand-in */ } }
  const memory = new ArrayBuffer(1 << 16);
  const module = new Proxy({ HEAPF32: new Float32Array(memory), wasmMemory: { buffer: memory } } as Record<string, unknown>, {
    get: (own, key) => {
      if (key === 'then') return undefined;
      if (typeof key !== 'string' || key in own) return own[key as string];
      if (key.endsWith('_create')) return () => ++created;
      if (key.endsWith('_destroy')) return () => { destroyed++; };
      if (key === '_malloc') return () => 8;
      if (/^[A-Z]/.test(key)) return Effect; // an Embind class
      return () => 0;
    },
  });
  vi.stubGlobal('__fakeModule', module);
  let Made!: new () => Processor;
  const scope: Record<string, unknown> = {
    AudioWorkletProcessor: class { port = { postMessage: () => undefined, onmessage: null }; },
    registerProcessor: (_: string, cls: new () => Processor) => { Made = cls; },
    sampleRate: 48000, currentTime: 0,
  };
  new Function(...Object.keys(scope), inlineWorkletImports(source, dir))(...Object.values(scope));
  return { proc: new Made(), live: () => created - destroyed, made: () => created };
}

describe('an effect removed while it loads', () => {
  it('finds the effect worklets', () => expect(worklets.length).toBeGreaterThanOrEqual(83));

  it.each(worklets)('$dir/$file holds no instance', async ({ source, dir }) => {
    const factory = /return (create\w+);/.exec(source)![1];
    // Some handlers take the event, some its data
    const message = (data: Record<string, unknown>) => ({ ...data, data });
    const init = message({ type: 'init', wasmBinary: new ArrayBuffer(8), jsCode: `const ${factory} = async () => globalThis.__fakeModule` });

    const kept = start(source, dir);
    await kept.proc.handleMessage(init);
    expect(kept.made(), 'the stand-in module starts the effect').toBe(1);

    const removed = start(source, dir);
    const loading = removed.proc.handleMessage(init);
    await removed.proc.handleMessage(message({ type: 'dispose' }));
    await loading;
    expect(removed.live()).toBe(0);
  });
});
