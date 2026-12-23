/**
 * Oktalyzer songs drew the grid out of step with the sound (45.okta): the worklet posted no position, so the grid ran on
 * the tracker's clock from the moment of play, while the player waits its first row's ticks before it plays row 0.
 * The worklet posts the player's own row now. Real worklet and WASM, whole song.
 */
import { describe, it, expect } from 'vitest';
import { startWorklet, songBuffer, stereoOutputs, loadSharedWorkletScripts } from './workletHarness';
import { oktalyzerTransform } from '@/engine/oktalyzer/OktalyzerEngine';
import { parseOktalyzerFile } from '@/lib/import/formats/OktalyzerParser';
import { songRowTimeline } from '@/engine/dj/songRowTimeline';
import { gridStartFrame } from '@/engine/replayer/gridStartFrame';

const RATE = 48000;
const BLOCK = 128;
const TICK = RATE / 50;
interface Report { type?: string; frame: number; songPos: number; row: number }

async function play(name: string, seekFrame: number, wantReports: number, maxSeconds: number): Promise<Report[]> {
  loadSharedWorkletScripts();
  const { proc, send, posted } = await startWorklet('oktalyzer', 'Oktalyzer', oktalyzerTransform);
  await send({ type: 'loadModule', moduleData: songBuffer(`public/data/songs/oktalyzer/${name}`) });
  if (seekFrame > 0) await send({ type: 'seekFrames', frame: seekFrame });
  await send({ type: 'play' });
  posted.length = 0;
  const out = stereoOutputs(37);
  const reports: Report[] = [];
  for (let b = 0; b < (maxSeconds * RATE) / BLOCK && reports.length < wantReports; b++) {
    proc.process([], out);
    for (const m of posted.splice(0) as unknown as Report[]) if (m.type === 'position') reports.push({ frame: b * BLOCK, songPos: m.songPos, row: m.row });
  }
  return reports;
}

describe('an Oktalyzer grid stays on the row that is heard', { timeout: 300_000 }, () => {
  it.each(['45.okta', 'les granges brulees.okta'])('%s: every played row is reported, a constant lead-in after the grid clock', async (name) => {
    const song = parseOktalyzerFile(songBuffer(`public/data/songs/oktalyzer/${name}`), name);
    const grid = songRowTimeline(song);
    const n = grid.timesMs.length;
    const reports = await play(name, 0, n, grid.endMs / 1000 + 5);
    expect(reports.length, 'position reports').toBe(n);
    expect(reports.map((r) => `${r.songPos}:${r.row}`)).toEqual(Array.from(grid.songPos, (p, i) => `${p}:${grid.pattPos[i]}`));

    const lag = reports.map((r, i) => r.frame - (grid.timesMs[i]! / 1000) * RATE);
    console.log(`[okta sync] ${name}: ${n} rows, ${(grid.endMs / 1000).toFixed(1)} s, sound after the old grid clock: first row ${(lag[0]! / 48).toFixed(1)} ms, last row ${(lag[n - 1]! / 48).toFixed(1)} ms`);
    // The player's lead-in: the start speed's ticks. Reports have the resolution of one audio block; the one sample
    // more is for the grid's times, floating-point milliseconds (128.00000003 measured).
    const leadIn = song.initialSpeed * TICK;
    expect(Math.max(...lag.map((l) => Math.abs(l - leadIn)))).toBeLessThanOrEqual(BLOCK + 1);
  });

  it('a start at a row plays that row, not the one before it', async () => {
    const song = parseOktalyzerFile(songBuffer('public/data/songs/oktalyzer/45.okta'), '45.okta');
    const [first] = await play('45.okta', gridStartFrame(song, 2, 8, RATE)!, 1, 1);
    expect(first).toMatchObject({ frame: 0, songPos: 2, row: 8 });
  });
});
