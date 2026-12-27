/**
 * Play from the middle of a Klystrack song: the player started there with empty channels, so a note held since an
 * earlier row stayed silent or too soft until its next note. The real wasm and worklet run here.
 */
import { describe, expect, it } from 'vitest';
import { klysTransform } from '@/engine/klystrack/KlysEngine';
import { songBuffer, startWorklet, stereoOutputs } from './workletHarness';

interface Player {
  _klys_get_song_position(): number; _klys_get_num_channels(): number;
  _klys_get_channel_tap(): number; _klys_get_channel_tap_frames(): number; HEAPF32: Float32Array;
}
type Worklet = Awaited<ReturnType<typeof startWorklet>>;
const SONG = 'public/data/songs/klystrack/Ocean Loader III.kt', CALLS = 375; // calls of process() in a second
const out = stereoOutputs(1);
const player = ({ proc }: Worklet) => proc.wasm as unknown as Player;

/** Level in dB of every channel over the next second. */
function levels(w: Worklet): number[] {
  const m = player(w), sums = new Array<number>(m._klys_get_num_channels()).fill(0);
  for (let call = 0; call < CALLS; call++) {
    w.proc.process([], out);
    const frames = m._klys_get_channel_tap_frames(), tap = m._klys_get_channel_tap() >> 2;
    sums.forEach((_, c) => { for (let i = 0; i < frames; i++) sums[c] += m.HEAPF32[tap + c * frames + i] ** 2; });
  }
  return sums.map((s) => 10 * Math.log10(s / (CALLS * 128) + 1e-12));
}

/** Calls of process() until `there`, at most a minute of them. */
function playUntil({ proc }: Worklet, there: () => boolean): number {
  let calls = 0;
  while (!there() && calls < 60 * CALLS) { proc.process([], out); calls++; }
  return calls;
}

describe('Play from the middle of a Klystrack song', () => {
  it.each([96, 256])('row %i: every channel sounds as it does when the song plays there, on Play 1 and on Play 3', async (row) => {
    const w = await startWorklet('klystrack', 'Klystrack', klysTransform);
    await w.send({ type: 'loadSong', buffer: songBuffer(SONG) });
    await w.send({ type: 'play' });
    playUntil(w, () => player(w)._klys_get_song_position() >= row);
    const through = levels(w);
    expect(through.filter((db) => db > -40).length).toBeGreaterThan(2);

    for (let play = 1; play <= 3; play++) {
      await w.send({ type: 'stop' });
      await w.send({ type: 'loadSong', buffer: songBuffer(SONG) });
      await w.send({ type: 'setSongPosition', position: row });
      await w.send({ type: 'play' });
      expect(player(w)._klys_get_song_position()).toBe(row);
      out[0][0].fill(0);
      const calls = playUntil(w, () => out[0][0].some((v) => v !== 0));
      expect(calls, 'silence before the sound').toBeLessThan(CALLS / 5);
      expect(player(w)._klys_get_song_position()).toBe(row);
      levels(w).forEach((db, c) => {
        if (through[c] > -50) expect(Math.abs(db - through[c]), `play ${play}, channel ${c + 1}: ${db} dB, played through ${through[c]} dB`).toBeLessThan(3);
      });
    }
  }, 120000);
});
