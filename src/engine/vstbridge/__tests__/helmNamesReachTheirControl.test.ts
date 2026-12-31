// @vitest-environment node
/**
 * Regression, 31 December 2026: a stored Helm parameter went to another control of the engine. Its ids came from the
 * order of Helm's own parameter table, the engine numbers them by group (HelmWASM.cpp PARAM_DEFS): a stored cutoff
 * switched the harmonize of oscillator 1. And the modulations of a patch, which three of four factory patches
 * have, were left out. Asked of the shipped engine: each id has the range and default of its name in Helm's table, and
 * the modulations are exactly those the engine can connect.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { HELM_PARAMETER_ORDER, HELM_PARAM_ID, helmModulationKey } from '@/lib/helmPresetLoader';
import { HELM_PARAM_RANGES } from '@/lib/presetImport/tables/helmParams';
import { SYNTH_REGISTRY } from '../synth-registry';

const RATE = 48000;
const FRAMES = 128;
interface Synth {
  initialize(sampleRate: number): void;
  getParameterCount(): number;
  getParameterName(id: number): string;
  getParameterMin(id: number): number;
  getParameterMax(id: number): number;
  getParameterDefault(id: number): number;
  getParameter(id: number): number;
  setParameter(id: number, value: number): void;
  noteOn(note: number, velocity: number): void;
  process(l: number, r: number, n: number): void;
}

let open: () => Synth;
let render: (synth: Synth, seconds: number) => Float32Array;

beforeAll(async () => {
  const file = resolve(__dirname, '../../../../public/helm/Helm');
  let memory: WebAssembly.Memory | undefined;
  const orig = WebAssembly.instantiate;
  WebAssembly.instantiate = (async (...args: unknown[]) => {
    const result = await (orig as (...a: unknown[]) => Promise<unknown>).apply(WebAssembly, args);
    const instance = (result as { instance?: WebAssembly.Instance }).instance ?? (result as WebAssembly.Instance);
    memory = Object.values(instance.exports).find((v): v is WebAssembly.Memory => v instanceof WebAssembly.Memory);
    return result;
  }) as typeof WebAssembly.instantiate;
  const { default: create } = await import(/* @vite-ignore */ pathToFileURL(`${file}.js`).href) as
    { default: (o: object) => Promise<{ _malloc(n: number): number; HelmSynth: new () => Synth }> };
  const mod = await create({ wasmBinary: readFileSync(`${file}.wasm`) });
  WebAssembly.instantiate = orig;
  const [l, r] = [mod._malloc(FRAMES * 4), mod._malloc(FRAMES * 4)];
  open = () => { const synth = new mod.HelmSynth(); synth.initialize(RATE); return synth; };
  render = (synth, seconds) => {
    const blocks = Math.round(seconds * RATE / FRAMES);
    const out = new Float32Array(blocks * FRAMES);
    for (let b = 0; b < blocks; b++) {
      synth.process(l, r, FRAMES);
      out.set(new Float32Array(memory!.buffer, l, FRAMES), b * FRAMES);
    }
    return out;
  };
});

/** Quietest and loudest tenth of a second. */
const swing = (x: Float32Array) => {
  const step = RATE / 10;
  const levels = Array.from({ length: Math.floor(x.length / step) }, (_, i) =>
    Math.sqrt(x.subarray(i * step, (i + 1) * step).reduce((sum, v) => sum + v * v, 0) / step));
  return Math.min(...levels) / Math.max(...levels);
};

describe('Helm by name', () => {
  it('every control has the range and default Helm\'s table gives its name', () => {
    const synth = open();
    expect(synth.getParameterCount()).toBe(HELM_PARAMETER_ORDER.length);
    const engine = HELM_PARAMETER_ORDER.map((name, id) => [name, synth.getParameterMin(id), synth.getParameterMax(id), synth.getParameterDefault(id)]
      .map((v) => (typeof v === 'number' ? Number(v.toFixed(4)) : v)));
    expect(engine).toEqual(HELM_PARAMETER_ORDER.map((name) => [name, ...HELM_PARAM_RANGES[name].map((v) => Number(v.toFixed(4)))]));
    expect(SYNTH_REGISTRY.get('Helm')!.paramMapping).toBe(HELM_PARAM_ID);
  });

  it('the modulations are the ones the engine can connect, none missing', () => {
    const synth = open();
    const engine: Record<string, number> = {};
    for (let id = 1000; id < 20000; id++) {
      const [source, destination] = synth.getParameterName(id).split('>');
      if (destination) engine[helmModulationKey(source, destination)] = id;
    }
    expect(engine).toEqual(Object.fromEntries(Object.entries(HELM_PARAM_ID).filter(([key]) => key.startsWith('mod:'))));
    expect(Object.keys(engine).length).toBe(13 * 81);
  });

  it('the first note of an arpeggio is heard when it comes together with the patch', () => {
    const synth = open();
    synth.setParameter(HELM_PARAM_ID.arp_on, 1);
    synth.noteOn(60, 100); // no block of sound between the two: the note that starts a synth
    expect(Math.max(...render(synth, 1).map(Math.abs))).toBeGreaterThan(0.05);
  });

  it('a modulation is heard, goes away at 0 and can come back', () => {
    const synth = open();
    const tremolo = HELM_PARAM_ID[helmModulationKey('mono_lfo_1', 'volume')];
    synth.setParameter(HELM_PARAM_ID.mono_lfo_1_sync, 0);
    synth.setParameter(HELM_PARAM_ID.mono_lfo_1_frequency, 0); // 2^0 = 1 Hz
    synth.noteOn(60, 100);
    render(synth, 1); // attack
    const plain = swing(render(synth, 2));
    synth.setParameter(tremolo, 0.6);
    expect(synth.getParameter(tremolo)).toBeCloseTo(0.6, 5);
    const moved = swing(render(synth, 2));
    synth.setParameter(tremolo, 0);
    render(synth, 0.2);
    const off = swing(render(synth, 2));
    synth.setParameter(tremolo, 0.6);
    const again = swing(render(synth, 2));
    expect([plain > 0.8, moved < 0.4, off > 0.8, again < 0.4], `${plain} ${moved} ${off} ${again}`).toEqual([true, true, true, true]);
  });
});
