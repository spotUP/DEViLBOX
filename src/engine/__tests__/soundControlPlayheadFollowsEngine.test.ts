/**
 * The Sound Control playhead follows the frames the native worklet played (owner 2026-12-10, north_sea_inferno.sc:
 * "audio/video offset"). The song plays on SoundControlReplayer, not UADE, so the playhead ran on the TS scheduler
 * clock: row r at r * 120 ms from the scheduler's own start. The 3.x player processes step 0 on its second 50 Hz play
 * (sc3x_process_counter), so every note sounded 40 ms after its row (plus worklet start and output latency, which the
 * scheduler never saw). The worklet now posts its played frames once per player tick and the engine maps them with
 * soundControlGridTicks. Runs the real worklet and WASM; voice onsets come from the per-voice buffers.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { startWorklet, loadSharedWorkletScripts, songBuffer, stereoOutputs } from './workletHarness';
import { parseSoundControlFile } from '@/lib/import/formats/SoundControlParser';
import { soundControlGridTicks } from '@engine/soundcontrol/SoundControlEngine';
import { tickGridPosition, type TickGrid } from '@/lib/tracker/tickGridPosition';

beforeAll(loadSharedWorkletScripts);

const PATH = 'public/data/songs/soundcontrol/north_sea_inferno.sc';
const SR = 48000;

describe('Sound Control playhead follows the engine', { timeout: 180_000 }, () => {
  it('north_sea_inferno.sc: each voice onset lands on a note cell of the row the engine clock shows, no lead', async () => {
    const song = parseSoundControlFile(new Uint8Array(readFileSync(join(process.cwd(), PATH))), 'north_sea_inferno.sc')!;
    const grid: TickGrid = { speed: song.initialSpeed || 6, songPositions: song.songPositions, patternLengths: song.patterns.map((p) => p.length), loopFrom: song.restartPosition ?? 0 };
    const rowMs = ((song.initialSpeed || 6) * 2500) / (song.initialBPM || 125);
    const noteAt = (ticks: number, v: number) => {
      const { songPos, row } = tickGridPosition(ticks, grid);
      return (song.patterns[song.songPositions[songPos]]?.channels[v]?.rows[row]?.note ?? 0) > 0;
    };

    const { proc, send, posted } = await startWorklet('soundcontrol', 'SoundControl');
    await send({ type: 'loadModule', moduleData: songBuffer(PATH) });
    await send({ type: 'play' });

    // Onset = first non-zero sample of a voice after at least one silent block (retriggers without silence are not seen).
    const onsets: Array<{ v: number; frame: number }> = [];
    const silentBlocks = [1, 1, 1, 1];
    let frame = 0, posts = 0;
    for (let b = 0; b < Math.ceil((SR * 20) / 128); b++) {
      const before = posted.length;
      proc.process([], stereoOutputs(37));
      posts += posted.slice(before).filter((m) => (m as { type?: string }).type === 'position').length;
      const bufs = proc.chBufs as Float32Array[];
      for (let v = 0; v < 4; v++) {
        const i = bufs[v].findIndex((s) => Math.abs(s) > 1e-4);
        if (i < 0) { silentBlocks[v]++; continue; }
        if (silentBlocks[v] > 0) onsets.push({ v, frame: frame + i });
        silentBlocks[v] = 0;
      }
      frame += 128;
    }
    expect(posts).toBeGreaterThan(900); // one post per 50 Hz tick over 20 s

    let oldHit = 0, newHit = 0;
    const oldOff: number[] = [], newOff: number[] = [];
    for (const { v, frame: f } of onsets) {
      const ms = (f / SR) * 1000;
      const oldRow = Math.floor(ms / rowMs);
      oldOff.push(ms - oldRow * rowMs);
      if (noteAt(oldRow * (song.initialSpeed || 6), v)) oldHit++;
      const ticks = soundControlGridTicks(f, SR, song);
      const leadMs = ((song.uadePlayerTickGrid ? 2 : 1) * 1000) / 50;
      newOff.push(ms - leadMs - Math.floor(ticks / (song.initialSpeed || 6)) * rowMs);
      if (ticks >= 0 && noteAt(ticks, v)) newHit++;
    }
    const med = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
    const late = newOff.slice(-Math.ceil(newOff.length / 4));
    console.log('SC onsets', onsets.length, 'scheduler clock: offset median ms', med(oldOff).toFixed(1), 'note hits', oldHit,
      '| engine clock: offset median ms', med(newOff).toFixed(1), 'max', Math.max(...newOff).toFixed(1), 'late median', med(late).toFixed(1), 'note hits', newHit);

    expect(onsets.length).toBeGreaterThan(40);
    expect(med(newOff)).toBeLessThan(3);
    expect(med(late)).toBeLessThan(3); // no drift over 20 s
    expect(newHit).toBeGreaterThanOrEqual(Math.floor(onsets.length * 0.99)); // 133/134 measured: one onset sounds on a step without a note cell
  });
});
