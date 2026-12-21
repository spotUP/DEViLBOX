/**
 * SYNTRACKER-EDIT-DELAY: a knob that keeps turning late in a song on nuade is heard while it turns.
 *
 * An edited module is rendered silently up to the played frame before it takes over, which takes longer the later the
 * edit is in the song. A turning knob sends modules closer together than that. Each new module used to replace the one
 * still catching up, so none took over until the knob stopped.
 *
 * Real Nuade.worklet.js and Nuade.wasm, 60 s into a SynTracker song. The slice per quantum is fixed here, because the
 * worklet sizes it by measured time: the catch-up is about 60 quanta on every machine, and a module is sent every 20.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { loadSharedWorkletScripts, startWorklet, songBuffer, stereoOutputs, type WorkletMsg, type WorkletProc } from '../../__tests__/workletHarness';

const FILE = 'public/data/songs/syntracker/autumn melodies.synmod';
const START_QUANTA = Math.round((60 * 48000) / 128);
const SLICE_FRAMES = 48000;
const SEND_EVERY = 20;
const SENDS = 15;
const SETTLE_QUANTA = 400;
const LISTEN_QUANTA = 1500;

type Next = (target: number, max: number) => number;

/** The song with the first envelope step of every synth slot set to `amount` (syntracker.c stk_init offsets). */
function edited(amount: number): ArrayBuffer {
  const bytes = songBuffer(FILE);
  const v = new DataView(bytes);
  const data = 0x0a14 + (v.getUint16(0x12) + 1) * 128;
  for (let slot = 0; slot < 16; slot++) {
    const rec = 0x414 + slot * 16;
    if (v.getUint16(rec + 4) !== 0) v.setUint8(data + v.getUint32(rec) + 33, amount);
  }
  return bytes;
}

describe('edits sent closer together than the catch-up, late in a song on nuade', () => {
  let rig: { proc: WorkletProc; send: (m: unknown) => Promise<void>; posted: WorkletMsg[] };
  beforeAll(async () => {
    loadSharedWorkletScripts();
    rig = await startWorklet('nuade', 'Nuade');
    const m = (rig.proc as unknown as { module: { _nw_next_advance: Next; _nw_module_replace: () => number } }).module;
    m._nw_module_replace = () => 0; // not written in place: this is the reload that every other format and a changed layout takes
    const advance = m._nw_next_advance;
    m._nw_next_advance = (target) => advance(target, SLICE_FRAMES);
  }, 60_000);

  const play = (quanta: number): number[] => {
    const heard: number[] = [];
    for (let q = 0; q < quanta; q++) {
      const out = stereoOutputs(9);
      rig.proc.process([], out);
      heard.push(...out[0]![0]!, ...out[0]![1]!);
    }
    return heard;
  };
  const toStart = async (): Promise<void> => {
    await rig.send({ type: 'loadModule', bytes: songBuffer(FILE), playerId: '', fileName: 'autumn melodies.synmod', companions: [] });
    await rig.send({ type: 'play' });
    for (let q = 0; q < START_QUANTA; q++) rig.proc.process([], stereoOutputs(9));
    rig.posted.length = 0;
  };
  const swaps = () => rig.posted.filter((m) => m.type === 'swapDone').length;
  const firstDifference = (a: number[], b: number[]) => a.findIndex((v, i) => v !== b[i]);

  it('takes over while modules keep arriving, and ends as one swap of the last module', async () => {
    await toStart();
    let whileSending = 0;
    for (let k = 1; k <= SENDS; k++) {
      await rig.send({ type: 'swapModule', bytes: edited(k) });
      play(SEND_EVERY);
      whileSending = swaps();
    }
    play(SETTLE_QUANTA);
    const total = swaps();
    const steady = play(LISTEN_QUANTA);
    expect(rig.posted.filter((m) => m.type === 'error')).toEqual([]);

    await toStart();
    await rig.send({ type: 'swapModule', bytes: edited(SENDS) });
    play(SENDS * SEND_EVERY + SETTLE_QUANTA);
    expect(swaps()).toBe(1);
    const single = play(LISTEN_QUANTA);

    await toStart();
    await rig.send({ type: 'swapModule', bytes: edited(SENDS - 1) });
    play(SENDS * SEND_EVERY + SETTLE_QUANTA);
    const previous = play(LISTEN_QUANTA);

    expect(firstDifference(previous, single), 'the last edit can be heard in this part of the song').toBeGreaterThanOrEqual(0);
    expect(firstDifference(steady, single), 'the last module plays, from the state a single swap reaches').toBe(-1);
    expect(whileSending, 'modules that took over while more were being sent').toBeGreaterThanOrEqual(3);
    expect(total, 'only the newest waiting module follows').toBeLessThan(SENDS);
    await rig.send({ type: 'stop' });
  }, 120_000);
});
