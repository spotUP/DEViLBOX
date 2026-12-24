/**
 * One failed file load must not switch an effect off for the rest of the page's life.
 *
 * Each effect class keeps its worklet and WASM load per context. A failed load was kept too, so after one
 * network hiccup every later effect of that kind passed its input through unprocessed. The reverse scratch
 * buffer and the Deck C scratch bus had the same defect.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

type Loader = (ctx: BaseAudioContext) => Promise<void>;

const DIR = join(process.cwd(), 'src/engine/effects');
const LOADER = /static (?:async )?(ensureInitialized|_ensureRegistered|ensureModuleLoaded|load)\(/;
const modules = import.meta.glob<Record<string, unknown>>('../*.ts');
const files = readdirSync(DIR).filter((f) => f.endsWith('.ts') && LOADER.test(readFileSync(join(DIR, f), 'utf8')));

let online = true;
const fetchStub = vi.fn(async () => new Response(online ? 'engine' : 'not found', { status: online ? 200 : 404 }));

function context(): { ctx: AudioContext; addModule: ReturnType<typeof vi.fn>; setLoads: (loads: boolean) => void } {
  let loads = true;
  const addModule = vi.fn(async () => { if (!loads) throw new DOMException('Unable to load a worklet module.', 'AbortError'); });
  const gain = () => ({ gain: { value: 1 }, connect: () => {}, disconnect: () => {} });
  return { ctx: { audioWorklet: { addModule }, createGain: gain } as unknown as AudioContext, addModule, setLoads: (v) => { loads = v; } };
}

beforeEach(() => {
  online = true;
  fetchStub.mockClear();
  vi.stubGlobal('fetch', fetchStub);
  vi.stubGlobal('AudioWorkletNode', class { port = { postMessage: () => {}, onmessage: null }; connect() {} disconnect() {} });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('an effect whose files failed to load once', () => {
  it('covers every effect that loads a worklet', () => {
    const loadsAWorklet = readdirSync(DIR).filter((f) => /Effect\.ts$/.test(f) && /audioWorklet\.addModule|addWorkletModule/.test(readFileSync(join(DIR, f), 'utf8')));
    expect(loadsAWorklet.filter((f) => !files.includes(f))).toEqual([]);
    expect(files.length).toBeGreaterThanOrEqual(90);
  });

  it.each(files)('%s loads again for the next effect', async (file) => {
    const name = LOADER.exec(readFileSync(join(DIR, file), 'utf8'))![1];
    const owner = Object.values(await modules[`../${file}`]()).find((v) => typeof v === 'function' && name in v) as unknown as Record<string, Loader>;
    const load: Loader = (ctx) => owner[name](ctx);

    // The server answers 404 for the engine files. First, because the bytes are kept once they are loaded.
    online = false;
    const a = context();
    const first = await load(a.ctx).then(() => 'loaded', () => 'failed');
    expect(first).toBe(fetchStub.mock.calls.length > 0 ? 'failed' : 'loaded');
    online = true;
    await load(a.ctx);

    // The worklet file does not load.
    const b = context();
    b.setLoads(false);
    await expect(load(b.ctx)).rejects.toThrow();
    b.setLoads(true);
    b.addModule.mockClear();
    await Promise.all([load(b.ctx), load(b.ctx)]);
    await load(b.ctx);
    expect(b.addModule).toHaveBeenCalledTimes(1);
  });
});

describe('a scratch worklet that failed to load once', () => {
  it('loads again for the next reverse scratch buffer', async () => {
    const { DeckScratchBuffer } = await import('@engine/dj/DeckScratchBuffer');
    const c = context();
    c.setLoads(false);
    await expect(new DeckScratchBuffer(c.ctx, 0).init()).rejects.toThrow();
    c.setLoads(true);
    const next = new DeckScratchBuffer(c.ctx, 1);
    await next.init();
    expect(next.captureInput).not.toBeNull();
  });

  it('loads again for the next Deck C bus', async () => {
    const { createDeckCBus } = await import('@engine/dj/scratch/scratchDeckC');
    const c = context();
    const out = {} as AudioNode;
    c.setLoads(false);
    await expect(createDeckCBus(c.ctx, out)).rejects.toThrow();
    c.setLoads(true);
    expect((await createDeckCBus(c.ctx, out)).node).toBeDefined();
  });
});
