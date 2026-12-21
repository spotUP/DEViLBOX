/**
 * NUADE-LOOP-WHILE-EDITING: Play Pattern keeps looping while an edited module catches up, and the edit still arrives.
 *
 * An edited module is rendered silently up to the played frame before it takes over. The loop's wrap was off for that
 * time, so an edit late in a song let the playing pattern run on into the next one.
 *
 * Real Nuade.worklet.js and Nuade.wasm, a two second loop 60 s into a SynTracker song. The slice per quantum is fixed
 * here, because the worklet sizes it by measured time.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { loadSharedWorkletScripts, startWorklet, songBuffer, stereoOutputs, type WorkletMsg, type WorkletProc } from '../../__tests__/workletHarness';

const FILE = 'public/data/songs/syntracker/autumn melodies.synmod';
const PASS = 750; // quanta
const START = 60 * 48000;
const LOOP = { startFrame: START, endFrame: START + PASS * 128 };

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

describe('Play Pattern on nuade while an edited module catches up', () => {
  let rig: { proc: WorkletProc; send: (m: unknown) => Promise<void>; posted: WorkletMsg[] };
  let slice = 0;
  beforeAll(async () => {
    loadSharedWorkletScripts();
    rig = await startWorklet('nuade', 'Nuade');
    const m = (rig.proc as unknown as { module: { _nw_next_advance(target: number, max: number): number; _nw_module_replace: () => number } }).module;
    m._nw_module_replace = () => 0; // not written in place: this is the reload that every other format and a changed layout takes
    const advance = m._nw_next_advance;
    m._nw_next_advance = (target, max) => advance(target, slice || max);
  }, 60_000);

  const pass = (from = 0, to = PASS): Float32Array[] => {
    const heard: Float32Array[] = [];
    for (let q = from; q < to; q++) {
      const out = stereoOutputs(9);
      rig.proc.process([], out);
      heard.push(Float32Array.of(...out[0]![0]!, ...out[0]![1]!));
    }
    return heard;
  };
  const start = async (bytes: ArrayBuffer): Promise<void> => {
    slice = 0;
    await rig.send({ type: 'loadModule', bytes, playerId: '', fileName: 'autumn melodies.synmod', companions: [] });
    await rig.send({ type: 'seek', frame: LOOP.startFrame, loopStart: LOOP.startFrame });
    await rig.send({ type: 'setLoopFrames', loop: LOOP });
    await rig.send({ type: 'play' });
    rig.posted.length = 0;
  };
  const swaps = () => rig.posted.filter((m) => m.type === 'swapDone').length;
  /** The first quantum where two passes differ, -1 when they are the same. */
  const differ = (a: Float32Array[], b: Float32Array[]) => a.findIndex((q, i) => q.some((v, k) => v !== b[i]![k]));

  it.each([
    ['takes more than one pass', 100, 2400, 2],
    ['has passed the loop start when the playing song reaches the loop end', 120, 4650, 1],
  ])('the catch-up %s', async (_what, sentAt, frames, takesOverInPass) => {
    await start(edited(1));
    const old = pass();
    expect(differ(pass(), old), 'the loop repeats without an edit').toBe(-1);
    await start(edited(15));
    const fresh = pass();
    expect(differ(old, fresh), 'the edit can be heard in the loop').toBeGreaterThanOrEqual(0);

    await start(edited(1));
    pass(0, sentAt);
    await rig.send({ type: 'swapModule', bytes: edited(15) });
    slice = frames;
    expect(differ(pass(sentAt), old.slice(sentAt)), 'the playing song goes on to the loop end').toBe(-1);
    for (let p = 1; p < takesOverInPass; p++) expect(swaps(), 'still catching up').toBe(0);
    const second = pass();
    expect(Math.min(...[old, fresh].map((want) => differ(second.slice(0, 100), want))), 'the next pass starts at the loop start').toBe(-1);
    expect(swaps(), 'the edit arrives').toBe(1);
    expect(differ(pass(), fresh), 'later passes are the edited loop').toBe(-1);
    expect(differ(pass(), fresh), 'and stay so').toBe(-1);
    expect(rig.posted.filter((m) => m.type === 'error')).toEqual([]);
    await rig.send({ type: 'stop' });
  }, 120_000);
});
