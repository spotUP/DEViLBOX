/**
 * An edit late in a song stops the sound for a moment: the worklet opened the edited song and rendered it silently up to
 * the playing position inside the swap message (Sonix: 0.9 s of work at 3 minutes; a knob sends an edit every 300 ms).
 * Invariant: no message and no render quantum does work that grows with the time played. The playing song sounds until
 * the edited one stands at the same frame (public/shared/songSwap.js).
 *
 * The real worklet and wasm; the song is swapped for itself, so the output must stay the uninterrupted song's. The work is
 * counted in rendered frames, not in ms, so a busy machine does not change the verdict.
 */
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadSharedWorkletScripts, songBuffer, startWorklet, stereoOutputs } from './workletHarness';

loadSharedWorkletScripts();
const song = (p: string) => songBuffer(`public/data/songs/${p}`);
type Msg = Record<string, unknown>;

interface Engine {
  dir: string; stem: string; wasmStem?: string;
  /** The wasm function that renders the song, and the argument that is its frame count. */
  render: string; count: number;
  start(): Msg[];
  swap(): Msg;
}
const sonix = (type: string): Msg => {
  const dir = 'sonix-smus/ACE II/Instruments';
  const files = readdirSync(`public/data/songs/${dir}`).filter((f) => !f.startsWith('.'));
  return { type, moduleData: song('sonix-smus/ACE II/ACE II.smus'), sidecarFiles: files.map((f) => ({ path: `sonix/Instruments/${f}`, data: song(`${dir}/${f}`) })), songPath: 'sonix/song' };
};

const ENGINES: Record<string, Engine> = {
  Sonix: { dir: 'sonix', stem: 'Sonix', render: '_sonix_render', count: 1, start: () => [sonix('loadModule')], swap: () => sonix('swapModule') },
};

const PLAYED = 7500; // quanta: 20 s at 48 kHz
const MOST_FRAMES = 48000 + 128;

/** The engine with its song started, and the frames its wasm rendered since the last look. */
async function play(e: Engine) {
  const h = await startWorklet(e.dir, e.stem, undefined, e.wasmStem);
  for (const m of e.start()) await h.send(m);
  const proc = h.proc as unknown as { process(i: unknown[], o: Float32Array[][]): boolean; module: Record<string, (...a: number[]) => number>; songSwap?: { spare: { module: Record<string, (...a: number[]) => number> } | null } };
  let frames = 0;
  const counted = new WeakSet<object>();
  const count = () => {
    for (const m of [proc.module, proc.songSwap?.spare?.module]) {
      if (!m || counted.has(m)) continue;
      counted.add(m);
      const real = m[e.render];
      m[e.render] = (...a: number[]) => { frames += a[e.count]; return real(...a); };
    }
  };
  count();
  const quantum = (): Float32Array => {
    const outs = stereoOutputs(13);
    proc.process([], outs);
    count();
    const both = new Float32Array(256);
    both.set(outs[0][0]); both.set(outs[0][1], 128);
    return both;
  };
  const work = () => { const f = frames; frames = 0; return f; };
  const swaps = () => h.posted.filter((m) => m.type === 'moduleSwapped').length;
  return { ...h, quantum, work, swaps };
}
const tick = () => new Promise((r) => setTimeout(r, 1));

describe.each(Object.entries(ENGINES))('%s: an edit late in a song', (_name, e) => {
  it('never does the whole catch-up in one message or quantum, and the song plays on over the takeover', async () => {
    const live = await play(e);
    const plain = await play(e);
    for (let q = 0; q < PLAYED; q++) { live.quantum(); plain.quantum(); }
    live.work();
    await live.send(e.swap());
    let most = live.work();
    let differs = -1;
    let sounded = 0;
    let q = 0;
    for (let after = 0; after < 1000 && q < 20000; q++) {
      const a = live.quantum(), b = plain.quantum();
      most = Math.max(most, live.work());
      if (differs < 0 && a.some((v, i) => v !== b[i])) differs = q;
      for (const v of a) sounded = Math.max(sounded, Math.abs(v));
      if (live.swaps() > 0) after++;
      else if (q % 8 === 0) await tick(); // the second wasm instance is made meanwhile
    }
    expect(live.posted.filter((m) => m.type === 'error')).toEqual([]);
    expect(live.swaps(), 'the edited song took over').toBe(1);
    expect(sounded, 'the song is audible').toBeGreaterThan(0.001);
    expect(differs, 'quantum that differs from the uninterrupted song').toBe(-1);
    expect(most, 'frames rendered in one message or quantum').toBeLessThanOrEqual(MOST_FRAMES);
  }, 120_000);

  it('quick edits in a row: the first arrives, then the newest; a load during a catch-up drops the edit', async () => {
    const live = await play(e);
    for (let q = 0; q < PLAYED; q++) live.quantum();
    const until = async (n: number) => { for (let q = 0; q < 20000 && live.swaps() < n; q++) { live.quantum(); if (q % 8 === 0) await tick(); } return live.swaps(); };
    await live.send(e.swap());
    expect(await until(1)).toBe(1);
    for (let k = 0; k < 4; k++) { await live.send(e.swap()); live.quantum(); }
    expect(await until(3), 'the one under way and the newest').toBe(3);
    for (let q = 0; q < 3000; q++) live.quantum();
    expect(live.swaps(), 'the edits between are dropped').toBe(3);

    await live.send(e.swap());
    for (const m of e.start()) await live.send(m);
    for (let q = 0; q < 1000; q++) { live.quantum(); if (q % 8 === 0) await tick(); }
    expect(live.swaps(), 'the loaded song is not replaced').toBe(3);
    expect(live.posted.filter((m) => m.type === 'error')).toEqual([]);
  }, 120_000);
});
