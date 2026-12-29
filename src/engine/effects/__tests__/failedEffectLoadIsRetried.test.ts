/**
 * One failed file load must not switch an effect off for the rest of the page's life.
 *
 * Each effect class keeps its worklet and WASM load per context. A failed load was kept too, so after one
 * network hiccup every later effect of that kind passed its input through unprocessed. The reverse scratch
 * buffer and the Deck C scratch bus had the same defect, and so did the shared loaders of the MAME and bridge synths,
 * the TR-909 samples, the convolution kernel and the editor modules of the song formats.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

type Loader = (ctx: BaseAudioContext) => Promise<void>;

const DIR = join(process.cwd(), 'src/engine/effects');
const LOADER = /static (?:async )?(ensureInitialized|_ensureRegistered|ensureModuleLoaded|load)\(/;
const modules = import.meta.glob<Record<string, unknown>>('../*.ts');
const files = readdirSync(DIR).filter((f) => f.endsWith('.ts') && LOADER.test(readFileSync(join(DIR, f), 'utf8')));

/** Loads its engine with import(), which has no server here: the address holds the module itself, the file name behind it is a comment. */
const IMPORTS_ITS_ENGINE = ['PitchFormantEffect.ts'];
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
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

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
    if (IMPORTS_ITS_ENGINE.includes(file)) vi.stubEnv('BASE_URL', `data:text/javascript,${encodeURIComponent('export default async () => ({});')}//`);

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

describe('a shared loader that failed once', () => {
  const chip = async (ctx: AudioContext) => (await import('@engine/mame/mame-wasm-loader')).ensureMAMEModuleLoaded(ctx, 'TestChip', 'TestChip.worklet.js');
  const bridge = async (ctx: AudioContext) => {
    const { ensureVSTBridgeLoaded } = await import('@engine/vstbridge/vstbridge-loader');
    return ensureVSTBridgeLoaded(ctx, { id: 'TestBridge', wasmDir: 'test', wasmFile: 'test' } as Parameters<typeof ensureVSTBridgeLoaded>[1]);
  };

  it.each([['MAME chip', chip], ['bridge synth', bridge]])('%s: a missing file is a failed load, and the next synth loads it', async (_name, load) => {
    const { ctx } = context();
    online = false;
    expect(await load(ctx).then(() => 'loaded', () => 'failed')).toBe('failed');
    online = true;
    expect((await load(ctx)).jsCode).toBe('engine');
    fetchStub.mockClear();
    await load(ctx);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it.each([['MAME chip', chip], ['bridge synth', bridge]])('%s: a worklet that did not load is loaded for the next synth', async (_name, load) => {
    const c = context();
    c.setLoads(false);
    await expect(load(c.ctx)).rejects.toThrow('worklet module');
    c.setLoads(true);
    await expect(load(c.ctx)).resolves.toBeDefined();
  });

  it('the TR-909 loads its samples again', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('8 bytes.', { status: online ? 200 : 404 })));
    const { preloadTR909Resources } = await import('@engine/tr909/TR909Synth');
    const ctx = { createBuffer: () => ({ getChannelData: () => new Float32Array(2) }) } as unknown as AudioContext;
    online = false;
    await expect(preloadTR909Resources(ctx)).rejects.toThrow('404');
    online = true;
    await expect(preloadTR909Resources(ctx)).resolves.toBeUndefined();
  });

  it('the next reverb loads the convolution kernel again', async () => {
    const { loadKernel } = await import('@engine/audio/convolution');
    const c = context();
    online = false;
    expect(await loadKernel(c.ctx)).toBeNull();
    online = true;
    c.setLoads(false);
    expect(await loadKernel(c.ctx)).toBeNull();
    c.setLoads(true);
    expect((await loadKernel(c.ctx))?.byteLength).toBe('engine'.length);
  });
});

describe('an editor module that failed to load once', () => {
  const editors: Array<[string, () => Promise<unknown>]> = [
    ['axs/AxsEdit.js', async () => (await import('@engine/axs/axsEditWasm')).axsEditModule()],
    ['piece/PieceEdit.js', async () => (await import('@engine/piece/pieceEditWasm')).pieceEditModule()],
    ['pt3/Pt3Edit.js', async () => (await import('@engine/pt3/pt3EditWasm')).pt3EditModule()],
    ['t0ast/T0astEdit.js', async () => (await import('@engine/t0ast/t0astEditWasm')).t0astEditModule()],
    ['voices8/Voices8Edit.js', async () => (await import('@engine/voices8/voices8Wasm')).voices8EditModule()],
    ['berotracker/BeRoTrackerEdit.js', async () => (await import('@engine/berotracker/beRoTrackerEditWasm')).beRoTrackerEditModule()],
    ['amf/AmfEdit.js', async () => (await import('@lib/export/AMFExporter')).amfEditModule()],
    ['gdm/GdmEdit.js', async () => (await import('@lib/export/GDMExporter')).gdmEditModule()],
    ['rtm/RtmEdit.js', async () => (await import('@lib/export/RTMExporter')).rtmEditModule()],
    ['psm/PsmEdit.js', async () => (await import('@lib/export/PSMExporter')).psmEditModule()],
    ['p40a/P40aEdit.js', async () => (await import('@lib/import/formats/thePlayer40Codec')).loadP40aCodec()],
  ];

  // The address holds the module itself; the file name and the ?retry behind it are a comment.
  const site = (module: string) => vi.stubEnv('BASE_URL', `data:text/javascript,${encodeURIComponent(module)}//`);

  it.each(editors)('%s loads for the next song', async (_file, load) => {
    site('throw new Error("no network");');
    expect(await load().then(() => 'loaded', () => 'failed')).toBe('failed');
    site('export default async () => ({});');
    expect(await load().then(() => 'loaded', String)).toBe('loaded');
  });
});
