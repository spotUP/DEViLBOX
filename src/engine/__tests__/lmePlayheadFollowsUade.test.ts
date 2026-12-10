/**
 * The grid row shown while UADE plays a Leggless Music Editor song is the row whose notes Paula is playing.
 *
 * Regression (ledger LME-PLAYHEAD-OFFSET): the LME player steps on its own interrupt, so CIA-A Timer A
 * (update.tickCount) stays 0. The parser did not set song.uadePlayerTickGrid, UADEEngine's Timer A anchor never
 * set, and the playhead ran on the TS scheduler's clock: a constant offset from the sound from the first row. With
 * the flag, UADEEngine maps the player-interrupt count through playerTickGridPosition. This runs the real worklet and
 * WASM (workletHarness) and checks every note-on Paula gets against the cell the mapping points at in that block.
 */
import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { drainPaulaLog, PaulaNoteOns, type PaulaLogHost } from './gridOracle';
import { startWorklet, songBuffer, stereoOutputs } from './workletHarness';
import { parseLMEFile } from '@/lib/import/formats/LMEParser';
import { playerTickGridPosition, type TickGrid } from '@/lib/tracker/tickGridPosition';
import { uadePlayerHint } from '@/lib/import/uadePlayerHint';

type Wasm = PaulaLogHost & {
  _malloc(n: number): number;
  _uade_wasm_enable_paula_log(on: number): void;
};

const PATH = 'public/data/songs/leggless-music-editor/the punisher gameover.lme';

describe('LME playhead follows UADE', { timeout: 120_000 }, () => {
  it('the punisher gameover: the notes Paula starts are on note cells of the row the grid shows at that moment', async () => {
    const file = PATH.split('/').pop()!;
    const bytes = new Uint8Array(readFileSync(join(process.cwd(), PATH)));
    const song = parseLMEFile(bytes.slice().buffer as ArrayBuffer, file);
    expect(song.uadePlayerTickGrid).toBe(true);
    const grid: TickGrid = {
      speed: song.initialSpeed, songPositions: song.songPositions,
      patternLengths: song.patterns.map((p) => p.length), loopFrom: song.restartPosition ?? 0,
    };

    const { proc, send, posted } = await startWorklet('uade', 'UADE', async (c) => (await import('@/engine/uade/UADEEngine')).uadeTransform(c));
    await send({ type: 'load', buffer: songBuffer(PATH), filenameHint: uadePlayerHint(file), skipScan: true, subsong: 0, pinSubsong: false });
    await send({ type: 'play' });

    const wasm = proc._wasm as Wasm;
    wasm._uade_wasm_enable_paula_log(1);
    const logPtr = wasm._malloc(512 * 12);
    const noteRule = new PaulaNoteOns('armed');
    const wrong: string[] = [];
    let checked = 0;
    let timerATicks = 0;
    let lastTicks = 0;
    const blocks = Math.ceil((48000 * 15) / 128);
    for (let b = 0; b < blocks; b++) {
      proc._lastChannelPost = -1; // open the 50 ms throttle: this block posts its position
      const before = posted.length;
      proc.process([], stereoOutputs(37));
      const noteOns: number[] = [];
      for (const w of drainPaulaLog(wasm, logPtr)) {
        if (noteRule.push(w) !== null) noteOns.push(w.voice);
      }
      const pos = posted.slice(before).find((m) => m.type === 'position') as { playerTickCount?: number; tickCount?: number } | undefined;
      if (!pos) continue;
      timerATicks = Math.max(timerATicks, pos.tickCount ?? 0);
      const ticks = pos.playerTickCount ?? 0;
      if (ticks <= 0) continue;
      lastTicks = ticks;
      const { songPos, row } = playerTickGridPosition(ticks, grid);
      const pattern = song.patterns[song.songPositions[songPos]!]!;
      for (const ch of noteOns) {
        checked++;
        if (!(pattern.channels[ch]!.rows[row]!.note > 0)) wrong.push(`t=${((b * 128) / 48000).toFixed(2)}s voice ${ch}: pos ${songPos} row ${row} has no note`);
      }
    }
    // The clock the old path anchored on never moves for this player: that is why the flag is needed.
    expect(timerATicks).toBe(0);
    expect(checked).toBeGreaterThan(50);
    // Misses are slide / legato events the grid draws without a retrigger (lmeGridMatchesUade: 138/157 note-ons).
    expect(wrong.length / checked, wrong.slice(0, 5).join('\n')).toBeLessThan(0.15);
    // 15 s of 50 Hz player interrupts.
    expect(Math.abs(lastTicks - 750)).toBeLessThanOrEqual(3);
  });
});
