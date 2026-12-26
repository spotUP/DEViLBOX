/**
 * Turning the oscillator type to Wavetable stopped the whole Surge module: this build carried no fallback wavetable, so
 * the oscillator read outside an empty one, and every later note was silent.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, it, expect } from 'vitest';
import { SURGE_OSCILLATOR_TYPES, surgeIntValue, surgeOptions } from '@/components/instruments/curves/surgeCurves';

interface SurgeInstance {
  initialize(sampleRate: number): void;
  getParameterCount(): number;
  getParameterName(id: number): string;
  getParameter(id: number): number;
  setParameter(id: number, value: number): void;
  noteOn(note: number, velocity: number): void;
  noteOff(note: number): void;
  process(left: number, right: number, count: number): void;
}
interface SurgeModule {
  SurgeSynth: new () => SurgeInstance;
  _malloc(size: number): number;
  getValue(address: number, type: string): number;
}

const dir = process.env.SURGE_DIR ?? resolve(process.cwd(), 'public/surge');

async function load(): Promise<{ module: SurgeModule; surge: SurgeInstance }> {
  const { default: create } = await import(/* @vite-ignore */ pathToFileURL(`${dir}/Surge.js`).href) as {
    default: (options: object) => Promise<SurgeModule>;
  };
  const module = await create({ wasmBinary: readFileSync(`${dir}/Surge.wasm`), print: () => {}, printErr: () => {} });
  const surge = new module.SurgeSynth();
  surge.initialize(48000);
  return { module, surge };
}

async function peakAfterTypeChange(type: number): Promise<number> {
  const { module, surge } = await load();
  const id = Array.from({ length: surge.getParameterCount() }, (_, i) => i)
    .find((i) => surge.getParameterName(i) === 'A Osc 1 Type');
  if (id === undefined) throw new Error('no parameter "A Osc 1 Type"');
  const left = module._malloc(512);
  const right = module._malloc(512);
  const peak = (blocks: number): number => {
    let top = 0;
    for (let b = 0; b < blocks; b++) {
      surge.process(left, right, 128);
      for (let i = 0; i < 128; i++) top = Math.max(top, Math.abs(module.getValue(left + i * 4, 'float')));
    }
    return top;
  };
  surge.noteOn(64, 100);
  peak(20);
  surge.setParameter(id, surgeIntValue(type, SURGE_OSCILLATOR_TYPES.length - 1));
  peak(20);
  surge.noteOff(64);
  peak(100);
  surge.noteOn(67, 100);
  return peak(100);
}

describe('Surge oscillator types', () => {
  // Audio Input has no input here: it only has to leave the module alive
  it.each(SURGE_OSCILLATOR_TYPES.map((name, type) => [String(name), type] as const))('%s plays after a change under a held note', async (name, type) => {
    const peak = await peakAfterTypeChange(type);
    if (/audio in/i.test(name)) expect(Number.isFinite(peak)).toBe(true);
    else expect(peak).toBeGreaterThan(0.01);
  });

  // three names the engine source has commented out shifted every later pick to another type
  it('every list of the panel has as many names as the engine has values', async () => {
    const { surge } = await load();
    const wrong: string[] = [];
    for (let id = 0; id < surge.getParameterCount(); id++) {
      const name = surge.getParameterName(id);
      const options = surgeOptions(name);
      if (!options || / Subtype$/.test(name)) continue; // the engine narrows a subtype to the filter type of the moment
      const before = surge.getParameter(id);
      const values = new Set<number>();
      for (let i = 0; i <= 400; i++) {
        surge.setParameter(id, i / 400);
        values.add(surge.getParameter(id));
      }
      surge.setParameter(id, before);
      if (values.size !== options.length) wrong.push(`${name}: ${options.length} names, ${values.size} values`);
    }
    expect(wrong).toEqual([]);
  }, 60000);
});
