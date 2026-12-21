/**
 * SYNTRACKER-EDIT-STILL-LATE: a knob turned three minutes into a SynTracker song is heard at the next player tick.
 *
 * Every edit used to open the whole edited module and render it silently up to the played frame: 0.8 s at 3 minutes.
 * An edit that keeps the module's size and layout is now written into the module memory of the playing song.
 *
 * Real Nuade.worklet.js and Nuade.wasm. The reference for "heard" and "same position" is the same song without the edit.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { loadSharedWorkletScripts, startWorklet, songBuffer, stereoOutputs, type WorkletMsg, type WorkletProc } from '../../__tests__/workletHarness';

const SYNTRACKER = 'public/data/songs/syntracker/autumn melodies.synmod';
const START = 180 * 48000;
const SECOND = 375; // quanta
const QUANTA_50_MS = Math.floor((0.05 * 48000) / 128);

interface Nw { _nw_position(): number; _nw_loop_open(...a: number[]): number; _nw_module_replace(ptr: number, len: number): number }

/** The song with the amount of envelope step `step` of instrument `slot` (both 0-based) changed (offsets: syntracker.c stk_create). */
function synTrackerEdit(slot: number, amount: number, step = 0): ArrayBuffer {
  const bytes = songBuffer(SYNTRACKER);
  const v = new DataView(bytes);
  const data = 0x0a14 + (v.getUint16(0x12) + 1) * 128;
  v.setUint8(data + v.getUint32(0x414 + slot * 16) + 33 + step * 2, amount);
  return bytes;
}

/** The same bytes with four more at the end: another size, so it cannot be written in place. */
function longer(bytes: ArrayBuffer): ArrayBuffer {
  const out = new Uint8Array(bytes.byteLength + 4);
  out.set(new Uint8Array(bytes));
  return out.buffer;
}

describe('an edit that keeps the module layout, late in a song on nuade', () => {
  let rig: { proc: WorkletProc; send: (m: unknown) => Promise<void>; posted: WorkletMsg[] };
  let nw: Nw;
  let opens = 0;
  beforeAll(async () => {
    loadSharedWorkletScripts();
    rig = await startWorklet('nuade', 'Nuade');
    nw = (rig.proc as unknown as { module: Nw }).module;
    const open = nw._nw_loop_open;
    nw._nw_loop_open = (...a) => { opens++; return open(...a); };
  }, 60_000);

  const play = (quanta: number) => {
    const heard: Float32Array[] = [];
    const at: number[] = [];
    for (let q = 0; q < quanta; q++) {
      const out = stereoOutputs(9);
      rig.proc.process([], out);
      heard.push(Float32Array.of(...out[0]![0]!, ...out[0]![1]!));
      at.push(nw._nw_position());
    }
    return { heard, at };
  };
  const start = async (bytes: ArrayBuffer, frame: number, loop?: { startFrame: number; endFrame: number }): Promise<void> => {
    await rig.send({ type: 'loadModule', bytes, playerId: '', fileName: 'autumn melodies.synmod', companions: [] });
    await rig.send({ type: 'seek', frame, loopStart: loop ? loop.startFrame : -1 });
    if (loop) await rig.send({ type: 'setLoopFrames', loop });
    await rig.send({ type: 'play' });
    rig.posted.length = 0;
    opens = 0;
  };
  const of = (type: string) => rig.posted.filter((m) => m.type === type);
  const differ = (a: Float32Array[], b: Float32Array[]) => a.findIndex((q, i) => q.some((s, k) => s !== b[i]![k]));
  const silent = (a: Float32Array[]) => a.filter((q) => q.every((s) => s === 0)).length;

  it('is heard within 50 ms, at the same position and with no silent block', async () => {
    // Step 3 of instrument 2's envelope lasts 37 ticks, so it is running at these moments. A step that already ended
    // is not played again before the next note.
    const delays: number[] = [];
    for (let moment = 0; moment < 7; moment++) {
      const before = Math.round((moment * SECOND) / 4);
      await start(songBuffer(SYNTRACKER), START);
      play(before);
      const plain = play(2 * SECOND);

      await start(songBuffer(SYNTRACKER), START);
      play(before);
      await rig.send({ type: 'swapModule', bytes: synTrackerEdit(1, 8, 2) });
      const edited = play(2 * SECOND);

      const first = differ(edited.heard, plain.heard);
      delays.push(first);
      expect(first).toBeGreaterThanOrEqual(0);
      expect(first, 'quanta from the edit to the changed output').toBeLessThanOrEqual(QUANTA_50_MS);
      expect(edited.at, 'the song goes on from the same frame').toEqual(plain.at);
      expect(silent(edited.heard)).toBe(silent(plain.heard));
      expect(opens, 'no module was opened again').toBe(0);
      expect(of('swapDone')).toHaveLength(1);
      expect(of('error')).toEqual([]);
    }
    console.info(`[nuadeInPlace] ms from the send to the first changed quantum: ${delays.map((q) => ((q * 128) / 48).toFixed(1)).join(' ')}`);
  }, 60_000);

  it.each([
    ['in the first pass, before the loop copy or saved state is used', 0],
    ['in a later pass', 2],
  ])('survives the loop when it is made %s', async (_what, passes) => {
    const loop = { startFrame: START, endFrame: START + 2 * SECOND * 128 };
    await start(synTrackerEdit(1, 5), START, loop);
    play(2 * SECOND);
    const wanted = play(2 * SECOND).heard;
    await start(songBuffer(SYNTRACKER), START, loop);
    play(2 * SECOND);
    expect(differ(play(2 * SECOND).heard, wanted), 'the edit can be heard in the loop').toBeGreaterThanOrEqual(0);

    await start(songBuffer(SYNTRACKER), START, loop);
    play(passes * 2 * SECOND + 100);
    await rig.send({ type: 'swapModule', bytes: synTrackerEdit(1, 5) });
    play(2 * SECOND - 100);
    // The state at the loop start was rendered with the old bytes, but from there the edited bytes are played.
    const next = play(2 * SECOND).heard;
    const after = play(2 * SECOND).heard;
    expect(differ(after, next), 'every later pass is the same').toBe(-1);
    const late = SECOND; // the second half of the pass: the notes that sounded at the loop start are over
    expect(differ(next.slice(late), wanted.slice(late)), 'the edited module plays').toBe(-1);
    expect(of('error')).toEqual([]);
  }, 60_000);

  it('survives stop and play from the start', async () => {
    await start(synTrackerEdit(1, 5), 0);
    const wanted = play(20 * SECOND).heard;
    await start(songBuffer(SYNTRACKER), 0);
    expect(differ(play(20 * SECOND).heard, wanted), 'the edit can be heard here').toBeGreaterThanOrEqual(0);
    await rig.send({ type: 'swapModule', bytes: synTrackerEdit(1, 5) });
    await rig.send({ type: 'stop' });
    await rig.send({ type: 'play' });
    expect(differ(play(20 * SECOND).heard, wanted)).toBe(-1);
  }, 60_000);

  it('a module of another size is still opened and caught up, and an in-place edit after it is kept', async () => {
    await start(songBuffer(SYNTRACKER), START);
    await rig.send({ type: 'swapModule', bytes: longer(synTrackerEdit(1, 5)) });
    expect(opens).toBe(1);
    expect(of('swapDone')).toHaveLength(0);
    await rig.send({ type: 'swapModule', bytes: longer(synTrackerEdit(1, 9)) });
    for (let s = 0; s < 60 && of('swapDone').length < 2; s++) play(SECOND);
    expect(of('swapDone')).toHaveLength(2);
    expect(opens, 'the second one has the size of the module now playing').toBe(1);
    expect(of('error')).toEqual([]);
  }, 60_000);

  it('AProSys: an edit of the same size is heard within 50 ms from the same position', async () => {
    const file = 'public/data/songs/aprosys/action.aps';
    const bytes = songBuffer(file);
    const edit = songBuffer(file);
    const v = new DataView(edit);
    let at = 8; // "ADRVPACK", then sections of a u32 length and its data: the fifth holds the instruments
    for (let section = 0; section < 4; section++) at += 4 + v.getUint32(at);
    // the base volume, byte 0x15 of each record of 26 bytes (aprosys.c)
    for (let i = at + 4; i < at + 4 + v.getUint32(at); i += 26) v.setInt8(i + 0x15, v.getInt8(i + 0x15) - 10);

    await start(bytes, 20 * 48000);
    const plain = play(2 * SECOND);
    await start(bytes, 20 * 48000);
    await rig.send({ type: 'swapModule', bytes: edit });
    const edited = play(2 * SECOND);
    const first = differ(edited.heard, plain.heard);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThanOrEqual(QUANTA_50_MS);
    expect(edited.at).toEqual(plain.at);
    expect(opens).toBe(0);
    expect(of('error')).toEqual([]);
  }, 60_000);

  it('refuses a module whose instrument data moved, and leaves the playing one as it was', async () => {
    await start(songBuffer(SYNTRACKER), START);
    const plain = play(2 * SECOND).heard;
    await start(songBuffer(SYNTRACKER), START);
    const moved = songBuffer(SYNTRACKER);
    const v = new DataView(moved);
    v.setUint32(0x414 + 16, v.getUint32(0x414 + 16) + 2);
    const m = (rig.proc as unknown as { module: { _malloc(n: number): number; _free(p: number): void; HEAPU8: Uint8Array } }).module;
    const ptr = m._malloc(moved.byteLength);
    m.HEAPU8.set(new Uint8Array(moved), ptr);
    expect(nw._nw_module_replace(ptr, moved.byteLength)).toBe(0);
    m._free(ptr);
    expect(differ(play(2 * SECOND).heard, plain)).toBe(-1);
  }, 60_000);
});
