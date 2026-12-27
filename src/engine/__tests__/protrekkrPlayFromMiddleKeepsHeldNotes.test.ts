/**
 * Play from the middle of a ProTrekkr song: the player started there with empty tracks, so a note held since an
 * earlier position stayed silent until its next note. The real wasm and worklet run here.
 */
import { describe, expect, it } from 'vitest';
import { songBuffer, startWorklet, stereoOutputs } from './workletHarness';

interface Player {
  _ptk_position(): number; _ptk_row(): number; _ptk_tracks(): number; _ptk_track_buffer(track: number): number;
  HEAPF32: Float32Array;
}
type Worklet = Awaited<ReturnType<typeof startWorklet>>;
const AULRAL = 'public/data/songs/protrekkr-2/aulral.ptk';
// Has tracks switched off in the sequencer: the run to the start row then stepped through every frame, 6.45 s of silence.
const DEVENIR = 'public/data/songs/protrekkr/devenirunpoulet.ptk';
const CALLS = 375; // calls of process() in a second
const out = stereoOutputs(1);
const player = ({ proc }: Worklet) => proc.module as unknown as Player;

/** Level in dB of every track over the next two seconds. */
function levels(w: Worklet): number[] {
  const m = player(w), sums = new Array<number>(m._ptk_tracks()).fill(0);
  for (let call = 0; call < 2 * CALLS; call++) {
    w.proc.process([], out);
    sums.forEach((_, t) => { const at = m._ptk_track_buffer(t) >> 2; for (let i = 0; i < 128; i++) sums[t] += m.HEAPF32[at + i] ** 2; });
  }
  return sums.map((s) => 10 * Math.log10(s / (2 * CALLS * 128) + 1e-12));
}

/** Calls of process() until `there`, at most three minutes of them. */
function playUntil({ proc }: Worklet, there: () => boolean): number {
  let calls = 0;
  while (!there() && calls < 180 * CALLS) { proc.process([], out); calls++; }
  return calls;
}

describe('Play from the middle of a ProTrekkr song', () => {
  it.each([[AULRAL, 1, 0], [AULRAL, 5, 0], [AULRAL, 5, 20], [DEVENIR, 13, 0]])('%s position %i row %i: every track sounds as it does when the song plays there, on Play 1 and on Play 3', async (song, songPos, row) => {
    const w = await startWorklet('protrekkr', 'ProTrekkr');
    await w.send({ type: 'loadModule', moduleData: songBuffer(song) });
    await w.send({ type: 'play' });
    const m = player(w), there = () => m._ptk_position() === songPos && m._ptk_row() >= row;
    playUntil(w, there);
    const through = levels(w);
    expect(through.filter((db) => db > -45).length).toBeGreaterThan(1);

    for (let play = 1; play <= 3; play++) {
      await w.send({ type: 'stop' });
      await w.send({ type: 'loadModule', moduleData: songBuffer(song) });
      await w.send({ type: 'seekToRow', songPos, row });
      await w.send({ type: 'play' });
      out[0][0].fill(0);
      const calls = playUntil(w, () => out[0][0].some((v) => v !== 0));
      expect(calls, 'silence before the sound').toBeLessThan(CALLS / 4); // the run to the row works in fixed shares: 75 calls, 0.2 s, in the longest song here
      expect(there(), `at ${m._ptk_position()}/${m._ptk_row()}`).toBe(true);
      levels(w).forEach((db, t) => {
        if (through[t] > -50) expect(Math.abs(db - through[t]), `play ${play}, track ${t + 1}: ${db} dB, played through ${through[t]} dB`).toBeLessThan(3);
      });
    }
  }, 120000);
});
