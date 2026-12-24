/**
 * The Sound Control grid row shown while UADE plays follows the player's clock, one row per grid step (owner 2026-12-10 after
 * 2c9839a883: "too long patterns, note density, plays too fast"). The grid had one row per track step (30 ms, 128-row
 * positions, notes 4 rows apart) at speed 3, and CIA-A Timer A stays 0 for this player, so UADEEngine never anchored and the
 * playhead ran on the scheduler clock. A row is now the gcd of event lengths (4 steps = 6 ticks at 50 Hz) on the player tick.
 * Runs the real worklet and WASM.
 */
import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { drainPaulaLog, PaulaNoteOns, type PaulaLogHost } from './gridOracle';
import { startWorklet, songBuffer, stereoOutputs } from './workletHarness';
import { parseSoundControlFile } from '@/lib/import/formats/SoundControlParser';
import { playerTickGridPosition, tickGridPosition, type TickGrid } from '@/lib/tracker/tickGridPosition';
import { uadePlayerHint } from '@/lib/import/uadePlayerHint';

type Wasm = PaulaLogHost & { _malloc(n: number): number; _uade_wasm_enable_paula_log(on: number): void };
const PATH = 'public/data/songs/soundcontrol/north_sea_inferno.sc';

describe('Sound Control playhead follows UADE', { timeout: 180_000 }, () => {
  it('north_sea_inferno.sc: notes Paula starts land on note cells of the row the player clock shows', async () => {
    const song = parseSoundControlFile(new Uint8Array(readFileSync(join(process.cwd(), PATH))), 'north_sea_inferno.sc')!;
    const lens = song.songPositions.map((p) => song.patterns[p]!.length);
    let g = 0; const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
    for (const p of song.patterns) for (const c of p.channels.slice(0, 4)) c.rows.forEach((r, i) => { if (r.note > 0) g = gcd(g, i); });
    console.log('SC speed', song.initialSpeed, 'bpm', song.initialBPM, 'positions', lens.length, 'lens', lens.slice(0, 12).join(','), 'gcd note rows', g, 'player', song.uadePlayerTickGrid);
    const grid: TickGrid = { speed: song.initialSpeed, songPositions: song.songPositions, patternLengths: song.patterns.map((p) => p.length), loopFrom: song.restartPosition ?? 0, firstTick: song.uadePlayerFirstTick };
    const { proc, send, posted } = await startWorklet('uade', 'UADE', async (c) => (await import('@/engine/uade/UADEEngine')).uadeTransform(c));
    await send({ type: 'load', buffer: songBuffer(PATH), filenameHint: uadePlayerHint('north_sea_inferno.sc'), skipScan: true, subsong: 0, pinSubsong: false, companions: [] });
    await send({ type: 'play' });
    const wasm = proc._wasm as Wasm;
    wasm._uade_wasm_enable_paula_log(1);
    const logPtr = wasm._malloc(512 * 12);
    const noteRule = new PaulaNoteOns('armed');
    let timerA = 0, playerTicks = 0, firstA = -1;
    const on = { a: 0, aOff: 0, p: 0, pOff: 0 };
    for (let b = 0; b < Math.ceil((48000 * 15) / 128); b++) {
      proc._lastChannelPost = -1;
      const before = posted.length;
      proc.process([], stereoOutputs(37));
      const noteOns: number[] = [];
      for (const w of drainPaulaLog(wasm, logPtr)) if (noteRule.push(w) !== null) noteOns.push(w.voice);
      const pos = posted.slice(before).find((m) => m.type === 'position') as { playerTickCount?: number; tickCount?: number } | undefined;
      if (!pos) continue;
      timerA = pos.tickCount ?? 0; playerTicks = pos.playerTickCount ?? 0;
      if (firstA < 0 && timerA > 0) firstA = timerA;
      const check = (at: { songPos: number; row: number }, k: 'a' | 'p') => {
        const pat = song.patterns[song.songPositions[at.songPos]!]!;
        for (const ch of noteOns) { if (pat.channels[ch]!.rows[at.row]!.note > 0) on[k]++; else on[(k + 'Off') as 'aOff']++; }
      };
      if (firstA > 0) check(tickGridPosition(timerA - firstA, grid), 'a');
      if (playerTicks > 0) check(playerTickGridPosition(playerTicks, grid), 'p');
    }
    console.log('SC timerA', timerA, 'firstA', firstA, 'playerTicks', playerTicks, JSON.stringify(on));
    expect(song.uadePlayerTickGrid).toBe(true);
    expect(song.initialSpeed).toBe(6); // 4 steps of 1.5 ticks each = 120 ms a row, BPM 125 = 50 Hz ticks
    expect(song.initialBPM).toBe(125);
    expect(lens[0]).toBe(32);
    expect(timerA).toBe(0); // the clock the plain UADE path uses never moves for this player
    expect(Math.abs(playerTicks - 750)).toBeLessThan(10);
    expect(on.p).toBeGreaterThan(100);
    expect(on.p / (on.p + on.pOff)).toBeGreaterThan(0.9);
  });
});
