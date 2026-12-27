/**
 * Owner 2026-12-27, awake.hyb and cold-static-halo.hyb: "some channels died when i pressed play more than once".
 *
 * The second press stops the song and the third plays on from the row it stopped at. The player started there with empty
 * voices: a pad held since an earlier row, and every note that takes its instrument from an earlier row, stayed silent.
 * The real wasm and worklet run here.
 */
import { describe, expect, it } from 'vitest';
import { songBuffer, startWorklet, stereoOutputs } from './workletHarness';

interface Player { _hy_wasm_order(): number; _hy_wasm_row(): number; _hy_wasm_scope(track: number): number; HEAPU8: Uint8Array }
type Worklet = Awaited<ReturnType<typeof startWorklet>>;
const TRACKS = 12, CALLS = 375; // calls of process() in a second
const out = stereoOutputs(1);

/** The loudest scope sample of every track in the next seconds. */
function levels({ proc }: Worklet, seconds: number): number[] {
  const m = proc.module as unknown as Player, peaks = new Array<number>(TRACKS).fill(0);
  for (let call = 0; call < seconds * CALLS; call++) {
    proc.process([], out);
    for (let t = 0; t < TRACKS; t++) {
      for (const v of new Int16Array(m.HEAPU8.buffer, m._hy_wasm_scope(t), 128)) peaks[t] = Math.max(peaks[t], Math.abs(v));
    }
  }
  return peaks;
}

/** Calls of process() until `there`, at most two minutes of them. */
function playUntil({ proc }: Worklet, there: () => boolean): number {
  let calls = 0;
  while (!there() && calls < 120 * CALLS) { proc.process([], out); calls++; }
  return calls;
}

describe('Play after Stop in the middle of an Amiga Hybrid song', () => {
  it('a song loaded for a start in the middle renders nothing of its top before the seek', async () => {
    const w = await startWorklet('amiga-hybrid', 'AmigaHybrid');
    await w.send({ type: 'loadModule', moduleData: songBuffer('public/data/songs/amiga-hybrid/awake.hyb'), held: true });
    levels(w, 1);
    await w.send({ type: 'seekToRow', songPos: 13, row: 0 });
    await w.send({ type: 'play' });
    levels(w, 1);
    expect(w.posted.filter((p) => p.type === 'position')[0]).toMatchObject({ songPos: 13, row: 0 });
  }, 120000);

  it.each([['cold-static-halo', 4, 33], ['awake', 8, 5]])('%s: every channel that sounds on Play 1 sounds on Play 3', async (name, order, row) => {
    const song = songBuffer(`public/data/songs/amiga-hybrid/${name}.hyb`);
    const w = await startWorklet('amiga-hybrid', 'AmigaHybrid');
    const m = w.proc.module as unknown as Player;
    await w.send({ type: 'loadModule', moduleData: song });
    playUntil(w, () => m._hy_wasm_order() === order && m._hy_wasm_row() === row);
    const first = levels(w, 3);
    await w.send({ type: 'stop' });

    await w.send({ type: 'loadModule', moduleData: song });
    await w.send({ type: 'seekToRow', songPos: order, row });
    const from = w.posted.length;
    out[0][0].fill(0);
    const calls = playUntil(w, () => out[0][0].some((v) => v !== 0));
    const third = levels(w, 3);
    expect(w.posted.slice(from).find((p) => p.type === 'position')).toMatchObject({ songPos: order, row });

    expect(first.filter((level) => level > 200).length).toBeGreaterThan(3);
    first.forEach((level, t) => {
      if (level > 200) expect(third[t], `track ${t + 1} died`).toBeGreaterThan(level / 3);
      if (level === 0) expect(third[t], `track ${t + 1} plays a note that had ended`).toBeLessThan(200);
    });
    expect(calls, 'silence before the sound').toBeLessThan(CALLS * 2);
    expect(w.posted.filter((p) => p.type === 'error')).toEqual([]);
  }, 120000);

  it.each(['cold-static-halo', 'awake'])('%s: Play late in the song is not silent for more than two seconds', async (name) => {
    const w = await startWorklet('amiga-hybrid', 'AmigaHybrid');
    await w.send({ type: 'loadModule', moduleData: songBuffer(`public/data/songs/amiga-hybrid/${name}.hyb`) });
    await w.send({ type: 'seekToRow', songPos: 20, row: 5 });
    out[0][0].fill(0);
    expect(playUntil(w, () => out[0][0].some((v) => v !== 0))).toBeLessThan(CALLS * 2);
    expect(w.posted.filter((p) => p.type === 'error')).toEqual([]);
  }, 120000);
});
