/**
 * SunTronic: the row the playhead shows while UADE plays is the row the 68k replayer is playing.
 *
 * Regression (owner, 2026-12-25, shades2.sun: "grid wrong in all channels"): the grid's cells and row times were proven
 * against UADE by tick number (sunTronicRawTickExactUade, sunTronicTickExactUade), but nothing measured which row the
 * app shows at a tick. The songs carried no uadePlayerTickGrid, so UADEEngine took the playhead from CIA-A Timer A and
 * the TypeScript scheduler, not from the replayer's own interrupt count.
 *
 * Here the real worklet and WASM play the song. In every block the periods Paula holds name the replayer tick (the
 * port's per-tick periods are the oracle), and the position UADEEngine's mapping gives for the worklet's player-tick
 * count must be the row the port is on at that tick.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { drainPaulaLog, PAULA_REG, type PaulaLogHost } from './gridOracle';
import { startWorklet, songBuffer, stereoOutputs } from './workletHarness';
import { playerTickGridPosition, type TickGrid } from '@/lib/tracker/tickGridPosition';
import { songTickGrid } from '@/engine/replayer/tickGridFollow';
import { uadePlayerHint } from '@/lib/import/uadePlayerHint';
import { nuadeImportModule } from '@/engine/nuade/nuadeProbe';
import { sunWalkIn } from '@/engine/nuade/nuadeSunWalk';
import { parseSunTronicFile, parseSunTronicSong } from '@/lib/import/formats/SunTronicParser';
import { isSunTronicV13Format, parseSunTronicV13Score } from '@/lib/import/formats/SunTronicV13';
import { SunTronicPlayer } from '@/engine/suntronic/SunTronicPlayer';

type Wasm = PaulaLogHost & { _malloc(n: number): number; _uade_wasm_enable_paula_log(on: number): void };

const DIR = 'public/data/songs/suntronic';
const SONGS: string[] = (process.env.SUN_PLAYHEAD_SONGS
  ?? 'shades2.sun,shades.sun,msx-intro.sun,msx-cracktro.sun,msx-cracktro 2.sun,mic-0001.src,aliens.src,klavierlehrerin.src').split(',');
const SECONDS = Number(process.env.SUN_PLAYHEAD_SECONDS ?? 40);

interface Oracle {
  song: TrackerSong;
  /** Per replayer tick, per voice: the period after the tick. */
  periods: number[][];
  /** The replayer tick each played row starts on, in play order. */
  rowTick: number[];
}

async function oracleOf(name: string): Promise<Oracle> {
  const bytes = new Uint8Array(readFileSync(join(DIR, name)));
  const buffer = (): ArrayBuffer => bytes.slice().buffer as ArrayBuffer;
  const ticks = SECONDS * 50 + 50;
  if (!isSunTronicV13Format(bytes)) {
    const walk = sunWalkIn(await nuadeImportModule(), bytes)!;
    return { song: await parseSunTronicSong(buffer(), name), periods: walk.ticks.map((t) => t.map((v) => v.period)), rowTick: walk.rows.map((r) => r.tick) };
  }
  const player = new SunTronicPlayer(parseSunTronicV13Score(bytes), { subsong: 0 });
  const periods: number[][] = [], rowTick: number[] = [];
  let tick = 0;
  player.groupRecorder = (g) => { if (g.channel === 0) rowTick.push(tick); };
  for (; tick < ticks; tick++) periods.push(player.stepVblankOnce().voices.map((v) => v.period));
  return { song: parseSunTronicFile(buffer(), name), periods, rowTick };
}

describe('SunTronic playhead follows UADE', { timeout: 600_000 }, () => {
  for (const name of SONGS) {
    it(name, async () => {
      const { song, periods, rowTick } = await oracleOf(name);
      expect(song.gridUnmatchedReason).toBeUndefined();
      // A song with one row length has no played list: its rows play in the order of the position list.
      const inOrder = song.songPositions.flatMap((p, songPos) => song.patterns[p].channels[0].rows.map((_, row) => ({ songPos, row })));
      const timed = songTickGrid(song).played;
      const played = timed ?? { songPos: inOrder.map((r) => r.songPos), row: inOrder.map((r) => r.row) };
      // UADEEngine.subscribeToCoordinator's playerGrid.
      const grid: TickGrid = {
        speed: song.initialSpeed, songPositions: song.songPositions, patternLengths: song.patterns.map((p) => p.length),
        loopFrom: song.restartPosition ?? 0, passTicks: song.uadePassTicks, firstTick: song.uadePlayerFirstTick, played: timed,
      };

      const { proc, send, posted } = await startWorklet('uade', 'UADE', async (c) => (await import('@/engine/uade/UADEEngine')).uadeTransform(c));
      const companions = isSunTronicV13Format(new Uint8Array(readFileSync(join(DIR, name))))
        ? readdirSync(join(DIR, 'instr')).filter((f) => !f.startsWith('.')).map((f) => ({ filename: f, buffer: songBuffer(join(DIR, 'instr', f)) }))
        : [];
      await send({ type: 'load', buffer: songBuffer(join(DIR, name)), filenameHint: uadePlayerHint(name), skipScan: true, subsong: 0, pinSubsong: false, companions });
      await send({ type: 'play' });
      const wasm = proc._wasm as Wasm;
      wasm._uade_wasm_enable_paula_log(1);
      const logPtr = wasm._malloc(512 * 12);

      // Per player-tick count: the periods Paula held when the count was posted.
      const held = [0, 0, 0, 0];
      const heardAt = new Map<number, number[]>();
      let timerATicks = 0, lastTicks = 0;
      const blocks = Math.ceil((48000 * SECONDS) / 128);
      for (let b = 0; b < blocks; b++) {
        proc._lastChannelPost = -1; // open the 50 ms throttle: this block posts its position
        const before = posted.length;
        proc.process([], stereoOutputs(37));
        for (const w of drainPaulaLog(wasm, logPtr)) if (w.voice < 4 && w.reg === PAULA_REG.PER) held[w.voice] = w.value;
        const pos = posted.slice(before).find((m) => m.type === 'position') as { playerTickCount?: number; tickCount?: number } | undefined;
        if (!pos) continue;
        timerATicks = Math.max(timerATicks, pos.tickCount ?? 0);
        lastTicks = pos.playerTickCount ?? 0;
        // The last block of a count has all of that tick's writes.
        if (lastTicks > 0) heardAt.set(lastTicks, [...held]);
      }
      heardAt.delete(lastTicks); // its tick may be cut by the end of the run

      // Which replayer tick is player-tick count T: T - 1 - lead, the lead that makes the periods agree.
      const leads = [-1, 0, 1, 2, 3, 4, 5, 6, 7, 8].map((lead) => {
        let same = 0, compared = 0;
        for (const [count, heard] of heardAt) {
          const tick = periods[count - 1 - lead];
          if (!tick) continue;
          for (let v = 0; v < 4; v++) { compared++; if (tick[v] === heard[v]) same++; }
        }
        return { lead, same, compared };
      }).sort((a, b) => b.same - a.same);
      const [best, second] = leads;

      const wrong: string[] = [];
      let checked = 0;
      for (const count of heardAt.keys()) {
        const tick = count - 1 - best.lead;
        if (tick < rowTick[0] || tick >= periods.length || tick >= rowTick[rowTick.length - 1]) continue;
        let n = 0;
        while (n + 1 < rowTick.length && rowTick[n + 1] <= tick) n++;
        if (n >= played.songPos.length) continue; // first pass only: the oracle's rows after the song loops are not grid rows
        const shown = playerTickGridPosition(count, grid);
        checked++;
        if (shown.songPos !== played.songPos[n] || shown.row !== played.row[n]) {
          wrong.push(`player tick ${count}: playhead at position ${shown.songPos} row ${shown.row}, the replayer plays position ${played.songPos[n]} row ${played.row[n]}`);
        }
      }
      console.log(`[sun-playhead] ${name}: player ticks ${lastTicks}, timer A ${timerATicks}, lead ${best.lead} (${best.same}/${best.compared} periods, next lead ${second.lead} ${second.same}), `
        + `row 0 at replayer tick ${rowTick[0]}, first tick should be ${best.lead + rowTick[0]}, song has ${song.uadePlayerFirstTick}, flag ${song.uadePlayerTickGrid === true}, `
        + `rows checked ${checked}, wrong ${wrong.length}${wrong.length ? ': ' + wrong[0] : ''}`);
      // The oracle ticks are UADE's: the lead is beyond doubt.
      expect(best.compared).toBeGreaterThan(4 * 500);
      expect(best.same / best.compared).toBeGreaterThan(name.endsWith('.sun') ? 0.95 : 0.7);
      expect(best.same).toBeGreaterThan(second.same);
      expect(checked).toBeGreaterThan(500);
      // The app follows this count only with the flag; without it the playhead is on another clock.
      expect(song.uadePlayerTickGrid).toBe(true);
      expect(wrong.slice(0, 5)).toEqual([]);
    });
  }
});
