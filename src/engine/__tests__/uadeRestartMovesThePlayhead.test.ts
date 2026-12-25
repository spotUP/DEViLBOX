/**
 * UADE: when the song starts over, the playhead starts over with it, and muting channels does not start it over.
 *
 * Regression (owner, 2026-12-25, shades2.sun: "the suntronic music restarts patterns positions in the ui dont"):
 * the core reloads a song that ended (entry.c restart_for_loop) and left its tick counts running. It also took 20 s
 * of a mix made quiet by muted channels, or 512 s of play, for the end of the song, and started over mid-song.
 *
 * The heard side is the periods Paula holds, against the replayer port's per-tick periods; the shown side is the row
 * UADEEngine's mapping gives for the tick count the worklet posts.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { drainPaulaLog, PAULA_REG, type PaulaLogHost } from './gridOracle';
import { startWorklet, songBuffer, stereoOutputs } from './workletHarness';
import { playerTickGridPosition, type TickGrid } from '@/lib/tracker/tickGridPosition';
import { songTickGrid } from '@/engine/replayer/tickGridFollow';
import { uadePlayerHint } from '@/lib/import/uadePlayerHint';
import { nuadeImportModule } from '@/engine/nuade/nuadeProbe';
import { sunWalkIn } from '@/engine/nuade/nuadeSunWalk';
import { parseSunTronicSong } from '@/lib/import/formats/SunTronicParser';

type Wasm = PaulaLogHost & { _malloc(n: number): number; _uade_wasm_enable_paula_log(on: number): void; _uade_wasm_get_player_tick_count(): number };

const DIR = 'public/data/songs/suntronic';
const BLOCKS_PER_SECOND = 48000 / 128;
/** In step reads 0.93-1.00 (0.93: one gliding voice of shades2.sun is 1-2 period units off near the end); out of step fell to 0.00-0.26. */
const IN_STEP = 0.9;

/** Share of Paula periods equal to the ones the replayer has on the shown row, per ten seconds of play. */
async function agreement(name: string, seconds: number, muteMask = 0x0f): Promise<{ share: number[]; restarts: number[] }> {
  const path = `${DIR}/${name}`;
  const walk = sunWalkIn(await nuadeImportModule(), new Uint8Array(readFileSync(path)))!;
  const song = await parseSunTronicSong(songBuffer(path), name);
  const grid: TickGrid = {
    speed: song.initialSpeed, songPositions: song.songPositions, patternLengths: song.patterns.map((p) => p.length),
    loopFrom: song.restartPosition ?? 0, passTicks: song.uadePassTicks, firstTick: song.uadePlayerFirstTick, played: songTickGrid(song).played,
  };
  const tickOfRow = new Map(walk.rows.map((r, n) => [`${Math.floor(n / 16)}/${r.row}`, r.tick]));

  const { proc, send } = await startWorklet('uade', 'UADE', async (c) => (await import('@/engine/uade/UADEEngine')).uadeTransform(c));
  await send({ type: 'load', buffer: songBuffer(path), filenameHint: uadePlayerHint(name), skipScan: true, subsong: 0, pinSubsong: false, companions: [] });
  await send({ type: 'setLooping', value: true });
  await send({ type: 'setMuteMask', mask: muteMask });
  await send({ type: 'play' });
  const wasm = proc._wasm as Wasm;
  wasm._uade_wasm_enable_paula_log(1);
  const logPtr = wasm._malloc(512 * 12);

  const held = [0, 0, 0, 0];
  const same: number[] = [], compared: number[] = [], restarts: number[] = [];
  let last = 0, shown = '', rowStart = 0;
  for (let b = 0; b < seconds * BLOCKS_PER_SECOND; b++) {
    proc.process([], stereoOutputs(37));
    const count = wasm._uade_wasm_get_player_tick_count();
    if (count !== last && last > 0) {
      // The block before was the last of tick `last`: `held` has all of its writes.
      const at = playerTickGridPosition(last, grid);
      const key = `${at.songPos}/${at.row}`;
      if (key !== shown) { shown = key; rowStart = last; }
      const tick = walk.ticks[tickOfRow.get(key)! + last - rowStart];
      const slot = Math.floor(b / BLOCKS_PER_SECOND / 10);
      for (let v = 0; v < 4 && tick; v++) {
        compared[slot] = (compared[slot] ?? 0) + 1;
        same[slot] = (same[slot] ?? 0) + (tick[v].period === held[v] ? 1 : 0);
      }
      if (count < last) restarts.push(Math.round(b / BLOCKS_PER_SECOND));
    }
    last = count;
    for (const w of drainPaulaLog(wasm, logPtr)) if (w.voice < 4 && w.reg === PAULA_REG.PER) held[w.voice] = w.value;
  }
  const share = compared.map((n, i) => same[i] / n);
  console.log(`[uade-restart] ${name} mute mask ${muteMask}: count back at ${restarts.join(', ') || 'never'} s; agreement per 10 s ${share.map((s) => s.toFixed(2)).join(' ')}`);
  return { share, restarts };
}

describe('UADE: a restarted song restarts the playhead', { timeout: 900_000 }, () => {
  // One pass is 202 s, 188 s, 61 s, 51 s.
  for (const [name, seconds] of [['shades2.sun', 330], ['msx-intro.sun', 290], ['shades.sun', 200], ['msx-cracktro 2.sun', 170]] as const) {
    it(`${name}: shown row and heard row agree past the end of the song`, async () => {
      const { share } = await agreement(name, seconds);
      expect(Math.min(...share)).toBeGreaterThan(IN_STEP);
    });
  }

  it('msx-cracktro.sun: a song that goes round inside its own player is not restarted after 512 s', async () => {
    const { share, restarts } = await agreement('msx-cracktro.sun', 560);
    expect(restarts).toEqual([]);
    expect(Math.min(...share)).toBeGreaterThan(IN_STEP);
  });

  for (const mask of [0b0001, 0b0010, 0b0100, 0b1000, 0]) {
    it(`shades2.sun with only the channels ${mask.toString(2).padStart(4, '0')} on is not restarted in its first pass`, async () => {
      const { share, restarts } = await agreement('shades2.sun', 195, mask);
      expect(restarts).toEqual([]);
      expect(Math.min(...share)).toBeGreaterThan(IN_STEP);
    });
  }
});
