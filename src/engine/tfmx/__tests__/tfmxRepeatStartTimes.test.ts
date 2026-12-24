/**
 * Regression: "play from here" behind a TFMX step that is played again (EFFE 0001) started too early, because the
 * timing table counted every step once (mdat.turrican 2 level 1-desert, song 3, pattern 8: 74.24 s, really 138.24 s).
 * The start of every step is compared with the moment the decoder (public/tfmx/TFMX.wasm) first enters it.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { parseTFMXFile } from '@/lib/import/formats/TFMXParser';
import { tfmxStartFrame } from '@/engine/replayer/wasmEngineRegistry';
import { loadTfmxWalkModule } from '@/engine/__tests__/helpers/tfmxWalkHost';

const SONGS = 'public/data/songs/tfmx';
const RATE = 44100, BLOCK = 512;

async function startTimes(name: string, subsong: number) {
  const mdat = new Uint8Array(readFileSync(`${SONGS}/mdat.${name}`));
  const song = parseTFMXFile(mdat.slice().buffer as ArrayBuffer, `mdat.${name}`, subsong);
  const table = song.tfmxTimingTable!, steps = song.tfmxNative!.gridSteps;
  const session = (await loadTfmxWalkModule()).open(mdat, subsong, new Uint8Array(readFileSync(`${SONGS}/smpl.${name}`)));
  const entered = new Map<number, number>();
  const end = table[table.length - 1].cumulativeJiffies / 50;
  for (let samples = BLOCK; samples < end * RATE; samples += BLOCK) {
    session.render(BLOCK);
    const step = session.tracks()![0];
    if (!entered.has(step)) entered.set(step, samples / RATE);
  }
  const played = [...new Set(table.map((entry) => entry.patternIndex))].filter((p) => entered.has(steps[p]));
  return played.map((p) => ({ p, ours: tfmxStartFrame(song, p, 0, 48000)! / 48000, decoder: entered.get(steps[p])! }));
}

describe('TFMX play from here', () => {
  it.each([
    ['turrican 2 level 1-desert', 2, 12, [8, 138.24]], // steps repeat
    ['masterblazer race', 9, 16, [13, 46.08]], // steps repeat
    ['turrican 2 level 1-desert', 0, 60, [1, 0]], // no repeats
    ['turrican 2 level 1-desert', 30, 60, [1, 0]], // steps 68-79, of which 68 goes to step 8 (EFFE 0001)
    // the 7 voice command (EFFE 0003) sets the player rate as well
    ['apidya (title)', 0, 16, [1, 0]],
    ['turrican 3 intro', 0, 65, [1, 0]],
    ['carl lewis challenge', 0, 29, [1, 0]],
    ['hexuma-title', 0, 22, [1, 0]],
  ] as const)('%s, song %i: every step starts when the decoder first plays it', async (name, subsong, atLeast, [pattern, seconds]) => {
    if (!existsSync(`${SONGS}/mdat.${name}`)) return;
    const times = await startTimes(name, subsong);
    expect(times.length).toBeGreaterThanOrEqual(atLeast);
    expect(times.filter((t) => Math.abs(t.ours - t.decoder) > 0.06)).toEqual([]);
    if (seconds) expect(times.find((t) => t.p === pattern)?.ours).toBeCloseTo(seconds, 1);
  }, 120000);
});
