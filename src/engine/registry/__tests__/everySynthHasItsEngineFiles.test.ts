/**
 * PlayStation SPU, Yamaha SWP20 and Roland GP were offered with presets and drawn panels, but their worklet, glue and
 * wasm were never built: a key was silent. Every synth of the registry and the catalog is created here through
 * InstrumentFactory, and each engine file it asks for (worklet module, .js, .wasm) must be in public/.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { installRealWebAudio, realDelay } from '@/test/audio/realWebAudio';
import { publicFile } from '@/test/servePublicWasm';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

/** Synths without engine files: saved songs still open them, nothing offers them. This list may only shrink. */
const WITHOUT_ENGINE: Record<string, string> = {
  MAMEPS1SPU: '/mame/PS1SPU.worklet.js', MAMERolandGP: '/mame/RolandGP.worklet.js', MAMESWP20: '/mame/SWP20.worklet.js',
};

const requested = new Set<string>();
const ask = (url: string): string | null => {
  const path = url.split('?')[0];
  if (/\.(js|wasm)$/.test(path)) requested.add(path);
  return publicFile(path);
};

let offered: string[];
let presetTypes: Set<string>;

// The engines run without their processors, so many end in a rejection nobody waits for: only the files count here
const rejectionListeners = process.listeners('unhandledRejection');
afterAll(() => {
  process.removeAllListeners('unhandledRejection');
  rejectionListeners.forEach((l) => process.on('unhandledRejection', l));
});

beforeAll(async () => {
  process.removeAllListeners('unhandledRejection');
  process.on('unhandledRejection', () => {});
  installRealWebAudio();
  for (const level of ['log', 'warn', 'error', 'info', 'debug'] as const) vi.spyOn(console, level).mockImplementation(() => {});
  const g = globalThis as unknown as { AudioWorklet: { prototype: { addModule(url: string): Promise<void> } }; AudioWorkletNode: unknown; GainNode: typeof GainNode };
  g.AudioWorklet.prototype.addModule = async (url) => { if (!String(url).startsWith('blob:') && !ask(String(url))) throw new Error(`${url} is not in public/`); };
  // No processor runs: the node only has to exist, so an engine goes on to ask for the rest of its files
  class SilentWorkletNode extends g.GainNode {
    port = Object.assign(new EventTarget(), { postMessage() {}, start() {}, close() {}, onmessage: null });
    parameters = new Map();
    constructor(context: BaseAudioContext) { super(context); }
  }
  g.AudioWorkletNode = SilentWorkletNode;
  (window as unknown as { AudioWorkletNode: unknown }).AudioWorkletNode = SilentWorkletNode;
  const serve = (async (input: RequestInfo | URL) => {
    const file = ask(input instanceof Request ? input.url : String(input));
    return file ? new Response(new Uint8Array(readFileSync(file))) : new Response('', { status: 404 });
  }) as typeof fetch;
  globalThis.fetch = serve;
  window.fetch = serve;

  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  // A classic script is recorded and never answers
  const append = document.head.appendChild.bind(document.head);
  document.head.appendChild = (<T extends Node>(node: T): T => {
    if (!(node instanceof HTMLScriptElement) || !node.src) return append(node);
    ask(node.src);
    return node;
  }) as typeof document.head.appendChild;
  const { setDevilboxAudioContext } = await import('@/utils/audio-context');
  const Tone = await import('tone');
  const context = new AudioContext();
  Tone.setContext(context as never);
  setDevilboxAudioContext(context);

  const { SynthRegistry } = await import('../SynthRegistry');
  await import('../builtin');
  await import('../sdk');
  const { InstrumentFactory } = await import('@engine/InstrumentFactory');
  const { SYNTH_INFO, SYNTH_CATEGORIES, ALL_SYNTH_TYPES, catalogSynthConfig } = await import('@constants/synthCategories');
  const { UNCATALOGED_NAMES } = await import('@constants/synthCategories/helpers');
  const { FACTORY_PRESETS } = await import('@constants/factoryPresets');
  offered = [...ALL_SYNTH_TYPES, ...SYNTH_CATEGORIES.flatMap((c) => c.synths.map((s) => s.type))];
  presetTypes = new Set(FACTORY_PRESETS.map((p) => p.synthType as string));

  const types = [...new Set([...SynthRegistry.getAllIds(), ...Object.keys(SYNTH_INFO), ...Object.keys(UNCATALOGED_NAMES)])] as SynthType[];
  for (const type of types) {
    await SynthRegistry.ensure(type);
    try {
      const synth = InstrumentFactory.createInstrument({ id: 1, name: type, type: 'synth', effects: [], volume: -12, pan: 0, ...catalogSynthConfig(type) } as InstrumentConfig) as unknown as Partial<{ ensureInitialized(): Promise<void>; triggerAttack(note: string, time?: number, velocity?: number): void }>;
      // Some engines load at the first note or when a song load waits for them
      void synth.ensureInitialized?.()?.catch(() => {});
      synth.triggerAttack?.('C4', 0, 1);
    } catch { /* an engine that needs a browser part this test lacks: the files it asked for are recorded */ }
    await realDelay(15);
  }
  await realDelay(500);
}, 240_000);

describe('every synth has its engine files', () => {
  it('asks for files that are in public/', () => {
    expect(requested.size).toBeGreaterThan(300);
    expect([...requested].filter((url) => !publicFile(url)).sort()).toEqual(Object.values(WITHOUT_ENGINE).sort());
  });

  it('offers no synth and no preset without an engine', () => {
    expect(Object.keys(WITHOUT_ENGINE).filter((t) => offered.includes(t))).toEqual([]);
    expect(Object.keys(WITHOUT_ENGINE).filter((t) => presetTypes.has(t))).toEqual([]);
  });
});
