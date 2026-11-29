// @vitest-environment node
/**
 * A typed key on a whole-song instrument (QuadraComposer, SoundFX) reaches the engine's
 * own note routine and sounds (WHOLE-SONG-KEYBOARD-SILENT, 2026-11-29).
 *
 * Two halves of one path:
 *  1. WholeSongKeyboardSynth (what ToneEngine builds for these synthTypes) posts
 *     {type:'noteOn', instrument, period} to the engine with the ProTracker period of the key.
 *  2. The engine's real worklet + WASM (`<fmt>_note_on`) renders sound from that message with
 *     the song stopped, and noteOff silences it.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadSharedWorkletScripts, startWorklet, stereoOutputs, ROOT } from './workletHarness';
import { soundfxTransform } from '@/engine/soundfx/soundfxTransform';

const posts: Array<{ engine: string; msg: Record<string, unknown> }> = [];
function fakeEngine(engine: string) {
  return {
    output: { connect: () => {}, disconnect: () => {} },
    noteOn: (instrument: number, period: number, velocity: number) => posts.push({ engine, msg: { type: 'noteOn', instrument, period, velocity } }),
    noteOff: () => posts.push({ engine, msg: { type: 'noteOff' } }),
  };
}
vi.mock('@/engine/quadracomposer/QuadraComposerEngine', () => {
  const e = fakeEngine('qc');
  return { QuadraComposerEngine: { getInstance: () => e } };
});
vi.mock('@/engine/soundfx/SoundFxEngine', () => {
  const e = fakeEngine('sfx');
  return { SoundFxEngine: { getInstance: () => e } };
});
vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<typeof import('@/utils/audio-context')>()),
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect: () => {}, disconnect: () => {} }) }),
}));

const ENGINES = [
  { synthType: 'QuadraComposerWasmSynth', tag: 'qc', dir: 'quadracomposer', stem: 'QuadraComposer', song: 'public/data/songs/quadra-composer/synth_corn.emod', transform: 'qc' },
  { synthType: 'SoundFxWasmSynth', tag: 'sfx', dir: 'soundfx', stem: 'SoundFx', song: 'public/data/songs/soundfx/batdance.sfx', transform: soundfxTransform },
] as const;

function renderRms(proc: { process(i: Float32Array[][], o: Float32Array[][]): boolean }, blocks: number): number {
  let sum = 0, n = 0;
  for (let b = 0; b < blocks; b++) {
    const out = stereoOutputs(1);
    proc.process([], out);
    for (const ch of out[0]) for (const v of ch) { sum += v * v; n++; }
  }
  return Math.sqrt(sum / n);
}

describe('whole-song instruments play from the keyboard', { timeout: 120000 }, () => {
  it.each(ENGINES)('$synthType: the key posts noteOn with the ProTracker period', async ({ synthType, tag }) => {
    const { WholeSongKeyboardSynth } = await import('@/engine/wholeSongKeyboard/WholeSongKeyboardSynth');
    const synth = new WholeSongKeyboardSynth(synthType);
    synth.set('instrumentIndex', 2);
    posts.length = 0;
    synth.triggerAttack('C2', undefined, 1);
    synth.triggerRelease();
    expect(posts.filter((p) => p.engine === tag).map((p) => p.msg)).toEqual([
      { type: 'noteOn', instrument: 2, period: 428, velocity: 64 },   // periodNotes.ts: 428 = C-2
      { type: 'noteOff' },
    ]);
    synth.dispose();
  });

  it.each(ENGINES)('$synthType: the worklet note-on sounds with the song stopped, noteOff silences it', async ({ dir, stem, song, transform }) => {
    loadSharedWorkletScripts();
    // The engine module is mocked above for part 1; part 2 needs its real glue transform.
    const fn = transform === 'qc'
      ? (await vi.importActual<typeof import('@/engine/quadracomposer/QuadraComposerEngine')>('@/engine/quadracomposer/QuadraComposerEngine')).quadracomposerTransform
      : transform;
    const { proc, send } = await startWorklet(dir, stem, fn);
    const bytes = readFileSync(resolve(ROOT, song));
    await send({ type: 'loadModule', moduleData: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
    expect(renderRms(proc, 20)).toBe(0);   // not playing: silent

    let heard = -1;
    for (let inst = 0; inst < 31 && heard < 0; inst++) {
      await send({ type: 'noteOn', instrument: inst, period: 428, velocity: 64 });
      if (renderRms(proc, 40) > 1e-4) heard = inst;
      await send({ type: 'noteOff' });
    }
    expect(heard).toBeGreaterThanOrEqual(0);
    expect(renderRms(proc, 20)).toBe(0);
  });
});
