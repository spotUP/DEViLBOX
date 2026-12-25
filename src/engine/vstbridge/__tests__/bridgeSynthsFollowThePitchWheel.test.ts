// @vitest-environment node
/**
 * Regression: the pitch wheel (and every tracker slide, which VSTBridgeSynth.setFrequency sends as a wheel move) did
 * nothing on Sorcer, Melodica and the Tonewheel Organ: their engines inherited the empty WASMSynthBase::pitchBend.
 * Helm sent its wheels to MIDI channel 0 where its engine counts from 1, so they wrote before the start of an array.
 * Measures the pitch of the shipped modules.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const RATE = 48000;
const FRAMES = 128;
const NOTE = 69;

interface Synth {
  initialize(sampleRate: number): void;
  setParameter(id: number, value: number): void;
  noteOn(note: number, velocity: number): void;
  pitchBend(value: number): void;
  process(l: number, r: number, n: number): void;
}
interface WasmModule { _malloc(n: number): number; [cls: string]: unknown }

interface SynthDef { dir: string; file: string; cls: string; root: number; steady: Record<number, number> }

/** `steady`: parameters that leave one steady tone (no vibrato, noise, detune or key click).
 *  `root`: the pitch note 69 has with the wheel at rest; Sorcer's oscillators run an octave below the note. */
const SYNTHS: SynthDef[] = [
  { dir: 'sorcer', file: 'Sorcer', cls: 'SorcerSynth', root: 220, steady: { 0: 0, 1: 0 } },
  { dir: 'melodica', file: 'Melodica', cls: 'MelodicaWASMSynth', root: 440, steady: { 3: 0, 4: 0, 5: 0 } },
  { dir: 'tonewheel', file: 'Tonewheel', cls: 'TonewheelOrganSynth', root: 440, steady: { 0: 0, 1: 0, 12: 0, 14: 0 } },
  { dir: 'helm', file: 'Helm', cls: 'HelmSynth', root: 440, steady: {} },
];

async function open({ dir, file, cls, steady }: SynthDef) {
  const root = resolve(__dirname, '../../../../public', dir);
  let memory: WebAssembly.Memory | undefined;
  const orig = WebAssembly.instantiate;
  WebAssembly.instantiate = (async (...args: unknown[]) => {
    const result = await (orig as (...a: unknown[]) => Promise<unknown>).apply(WebAssembly, args);
    const instance = (result as { instance?: WebAssembly.Instance }).instance ?? (result as WebAssembly.Instance);
    memory = Object.values(instance.exports).find((v): v is WebAssembly.Memory => v instanceof WebAssembly.Memory);
    return result;
  }) as typeof WebAssembly.instantiate;
  let mod: WasmModule;
  try {
    const { default: create } = await import(/* @vite-ignore */ pathToFileURL(resolve(root, `${file}.js`)).href) as
      { default: (o: object) => Promise<WasmModule> };
    mod = await create({ wasmBinary: readFileSync(resolve(root, `${file}.wasm`)) });
  } finally {
    WebAssembly.instantiate = orig;
  }
  const synth = new (mod[cls] as new () => Synth)();
  synth.initialize(RATE);
  for (const [id, value] of Object.entries(steady)) synth.setParameter(Number(id), value);
  const l = mod._malloc(FRAMES * 4);
  const r = mod._malloc(FRAMES * 4);
  const render = (seconds: number): Float32Array => {
    const blocks = Math.round(seconds * RATE / FRAMES);
    const out = new Float32Array(blocks * FRAMES);
    for (let b = 0; b < blocks; b++) {
      synth.process(l, r, FRAMES);
      out.set(new Float32Array(memory!.buffer, l, FRAMES), b * FRAMES);
    }
    return out;
  };
  return { synth, render };
}

/** Strength of the tone `cents` away from `root`, Hann window. */
function level(x: Float32Array, root: number, cents: number): number {
  const w = 2 * Math.PI * root * Math.pow(2, cents / 1200) / RATE;
  let re = 0, im = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i] * (1 - Math.cos(2 * Math.PI * i / x.length));
    re += v * Math.cos(w * i);
    im += v * Math.sin(w * i);
  }
  return Math.hypot(re, im);
}

/** Pitch of the fundamental in cents from `root`, searched within +-300 cents. */
function centsOf(x: Float32Array, root: number): number {
  let best = 0;
  let top = -1;
  const scan = (from: number, to: number, step: number) => {
    for (let c = from; c <= to; c += step) {
      const v = level(x, root, c);
      if (v > top) { top = v; best = c; }
    }
  };
  scan(-300, 300, 10);
  const coarse = best;
  scan(coarse - 10, coarse + 10, 0.5);
  expect(top, 'the synth sounds').toBeGreaterThan(1);
  return best;
}

async function bentCents(def: SynthDef, wheel: number, when: 'sounding' | 'later'): Promise<number> {
  const { synth, render } = await open(def);
  if (when === 'later') synth.pitchBend(wheel);
  synth.noteOn(NOTE, 100);
  render(0.2);
  if (when === 'sounding') synth.pitchBend(wheel);
  render(0.8);
  return centsOf(render(0.5), def.root);
}

const WHEEL = [[16383, 200], [12288, 100], [8192, 0], [0, -200]] as const;

describe.each(SYNTHS)('$file follows the pitch wheel', (def) => {
  it.each(WHEEL)('wheel at %i bends sounding and later notes by %i cents', async (wheel, cents) => {
    expect(Math.abs(await bentCents(def, wheel, 'sounding') - cents)).toBeLessThan(2);
    expect(Math.abs(await bentCents(def, wheel, 'later') - cents)).toBeLessThan(2);
  }, 60000);

  it('sounds the same after the wheel is back at the centre as with no wheel at all', async () => {
    const renderNote = async (wheel: number[]) => {
      const { synth, render } = await open(def);
      for (const w of wheel) synth.pitchBend(w);
      synth.noteOn(NOTE, 100);
      return render(1);
    };
    expect(await renderNote([16383, 8192])).toEqual(await renderNote([]));
  }, 60000);
});
