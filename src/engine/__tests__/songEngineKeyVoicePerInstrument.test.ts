// @vitest-environment node
/**
 * A key held on one instrument of a song keeps sounding while a key of another instrument is struck and let go. The song
 * engines played every key on the replayer's voice 0, so the second key took the first one's voice and its release muted both.
 * The keyboard synth and the engine's own key messages run against the real worklet and WASM.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSharedWorkletScripts, songBuffer, startWorklet, stereoOutputs, type WorkletProc } from './workletHarness';

vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<typeof import('@/utils/audio-context')>()),
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect: () => {}, disconnect: () => {} }) }),
}));

import { QuadraComposerEngine, quadracomposerTransform } from '@/engine/quadracomposer/QuadraComposerEngine';
import { WholeSongKeyboardSynth } from '@/engine/wholeSongKeyboard/WholeSongKeyboardSynth';

const ENGINES = [
  { synthType: 'QuadraComposerWasmSynth', engine: QuadraComposerEngine, dir: 'quadracomposer', stem: 'QuadraComposer', transform: quadracomposerTransform, song: 'public/data/songs/quadra-composer/synth_corn.emod' },
];

/** RMS of `blocks` render blocks. */
function level(proc: WorkletProc, blocks = 100): number {
  let sum = 0;
  for (let b = 0; b < blocks; b++) {
    const out = stereoOutputs(1);
    proc.process([], out);
    for (const side of out[0]) for (const v of side) sum += v * v;
  }
  return Math.sqrt(sum / (blocks * 256));
}

describe.each(ENGINES)('$synthType: every keyed instrument has its own voice', { timeout: 60000 }, ({ synthType, engine, dir, stem, transform, song }) => {
  let proc: WorkletProc;
  let synth: WholeSongKeyboardSynth;
  let sent: Promise<void>[];
  let sustaining: number[];
  const key = async (instrument: number, note: string) => { synth.set('instrumentIndex', instrument); synth.triggerAttack(note, undefined, 1); await Promise.all(sent); };
  const letGo = async (note?: string) => { synth.triggerRelease(note); await Promise.all(sent); };

  beforeEach(async () => {
    loadSharedWorkletScripts();
    const w = await startWorklet(dir, stem, transform);
    proc = w.proc;
    await w.send({ type: 'loadModule', moduleData: songBuffer(song) });
    sent = [];
    // The real engine's methods, with the worklet above in the place of its audio node.
    const live = Object.assign(Object.create(engine.prototype) as object, {
      output: { connect: () => {}, disconnect: () => {} },
      postKey: (m: unknown) => { sent.push(w.send(m)); },
    });
    vi.spyOn(engine, 'getInstance').mockReturnValue(live as never);
    synth = new WholeSongKeyboardSynth(synthType);
    sustaining = [];
    for (let i = 0; i < 31; i++) {
      await key(i, 'C2');
      level(proc, 400);
      if (level(proc) > 0.01) sustaining.push(i);
      await letGo('C2');
    }
    expect(sustaining.length, 'instruments that hold their sound').toBeGreaterThan(1);
  });

  it('a held key sounds on after a key of another instrument is struck and let go', async () => {
    const [a, b] = sustaining;
    await key(a, 'C2');
    level(proc, 400);
    const alone = level(proc, 400);
    await key(b, 'E2');
    level(proc, 100);
    await letGo('E2');
    const after = level(proc, 400);
    console.log(`[MEASURED] ${synthType}: instrument ${a} alone ${alone.toFixed(5)}, after instrument ${b} ${after.toFixed(5)}`);
    expect(after / alone).toBeGreaterThan(0.9);
    expect(after / alone).toBeLessThan(1.1);
    // The synth points at instrument b here: the key is found by its note.
    await letGo('C2');
    expect(level(proc)).toBe(0);
  });

  it('two instruments held on the same note end one by one', async () => {
    const [a, b] = sustaining;
    await key(a, 'C2');
    await key(b, 'C2');
    synth.set('instrumentIndex', a);
    await letGo('C2');
    expect(level(proc)).toBeGreaterThan(0.01);
    synth.set('instrumentIndex', b);
    await letGo('C2');
    expect(level(proc)).toBe(0);
  });

  it('a second key of the same instrument takes over its voice, and the release of the first does not end it', async () => {
    const [a] = sustaining;
    await key(a, 'C2');
    await key(a, 'E2');
    await letGo('C2');
    expect(level(proc)).toBeGreaterThan(0.01);
    await letGo('E2');
    expect(level(proc)).toBe(0);
  });

  it('release all ends every held instrument', async () => {
    for (let i = 0; i < 6; i++) await key(i, 'C2');   // more than the replayer has voices
    synth.releaseAll();
    await Promise.all(sent);
    expect(level(proc)).toBe(0);
  });
});
