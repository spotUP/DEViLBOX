/**
 * The grid row shown while UADE plays an Infogrames or Forgotten Worlds module follows the player's own clock.
 *
 * Regression (owner 2026-12-10, "audio/video is not synced"): both players step on their own interrupt (CIA-A
 * Timer B), so CIA-A Timer A (update.tickCount) stays 0. The parsers did not set song.uadePlayerTickGrid, so
 * UADEEngine's `tickCount <= 0` guard returned on every update and the playhead ran on the TS scheduler's clock,
 * not the audio clock. Same class as tonyWilliamsPlayheadFollowsUade. Runs the real worklet and WASM.
 */
import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { drainPaulaLog, PaulaNoteOns, type PaulaLogHost } from './gridOracle';
import { startWorklet, songBuffer, stereoOutputs } from './workletHarness';
import { parseInfogramesFile } from '@/lib/import/formats/InfogramesParser';
import { parseForgottenWorldsFile } from '@/lib/import/formats/ForgottenWorldsParser';
import { playerTickGridPosition, type TickGrid } from '@/lib/tracker/tickGridPosition';
import { uadePlayerHint } from '@/lib/import/uadePlayerHint';
import type { TrackerSong } from '@/engine/TrackerReplayer';

type Wasm = PaulaLogHost & { _malloc(n: number): number; _uade_wasm_enable_paula_log(on: number): void };

async function run(path: string, song: TrackerSong, companion?: string) {
  const grid: TickGrid = {
    speed: song.initialSpeed, songPositions: song.songPositions,
    patternLengths: song.patterns.map((p) => p.length), loopFrom: song.restartPosition ?? 0,
  };
  const { proc, send, posted } = await startWorklet('uade', 'UADE', async (c) => (await import('@/engine/uade/UADEEngine')).uadeTransform(c));
  const companions = companion ? [{ filename: companion.split('/').pop()!, buffer: songBuffer(companion) }] : [];
  await send({ type: 'load', buffer: songBuffer(path), filenameHint: uadePlayerHint(path.split('/').pop()!), skipScan: true, subsong: 0, pinSubsong: false, companions });
  await send({ type: 'play' });
  const wasm = proc._wasm as Wasm;
  wasm._uade_wasm_enable_paula_log(1);
  const logPtr = wasm._malloc(512 * 12);
  const noteRule = new PaulaNoteOns('armed');
  let onCell = 0, offCell = 0, timerA = 0, playerTicks = 0;
  for (let b = 0; b < Math.ceil((48000 * 15) / 128); b++) {
    proc._lastChannelPost = -1;
    const before = posted.length;
    proc.process([], stereoOutputs(37));
    const noteOns: number[] = [];
    for (const w of drainPaulaLog(wasm, logPtr)) if (noteRule.push(w) !== null) noteOns.push(w.voice);
    const pos = posted.slice(before).find((m) => m.type === 'position') as { playerTickCount?: number; tickCount?: number } | undefined;
    if (!pos) continue;
    timerA = Math.max(timerA, pos.tickCount ?? 0);
    playerTicks = pos.playerTickCount ?? 0;
    if (playerTicks <= 0) continue;
    const { songPos, row } = playerTickGridPosition(playerTicks, grid);
    const pattern = song.patterns[song.songPositions[songPos]!]!;
    for (const ch of noteOns) {
      if (pattern.channels[ch]!.rows[row]!.note > 0) onCell++; else offCell++;
    }
  }
  return { onCell, offCell, timerA, playerTicks };
}

describe('Infogrames / Forgotten Worlds playhead follows UADE', { timeout: 180_000 }, () => {
  it('advantage tennis: notes Paula starts land on note cells of the row the grid shows', async () => {
    const path = 'public/data/songs/infogrames/advantage tennis-intro.dum';
    const song = parseInfogramesFile(new Uint8Array(readFileSync(join(process.cwd(), path))).slice().buffer as ArrayBuffer, path);
    expect(song.uadePlayerTickGrid).toBe(true);
    const r = await run(path, song, path.replace(/\.dum$/, '.ins'));
    expect(r.timerA).toBe(0); // the clock the old path used never moves for this player
    // 15 s at BPM 266 (106.6 Hz player interrupt) = about 1600 player ticks.
    expect(Math.abs(r.playerTicks - 1600)).toBeLessThan(20);
    // The player starts a few notes one tick ahead of their cell; nearly all land on it.
    expect(r.onCell).toBeGreaterThan(150);
    expect(r.onCell / (r.onCell + r.offCell)).toBeGreaterThan(0.9);
  });

  it('forgotten worlds intro: the grid follows the 50 Hz player interrupt', async () => {
    const path = 'public/data/songs/forgotten-worlds/forgotten worlds intro.fw';
    const song = parseForgottenWorldsFile(new Uint8Array(readFileSync(join(process.cwd(), path))).slice().buffer as ArrayBuffer, path);
    expect(song.uadePlayerTickGrid).toBe(true);
    const r = await run(path, song);
    expect(r.timerA).toBe(0);
    expect(Math.abs(r.playerTicks - 750)).toBeLessThan(10);
  });
});
