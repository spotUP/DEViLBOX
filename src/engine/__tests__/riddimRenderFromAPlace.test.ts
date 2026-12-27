// @vitest-environment node
/**
 * The riddim fitter compares renders that start at the first note of an instrument. The player goes to such a place over
 * several silent calls of render(); the fitter took that silence for the song: "the reference from order 1 row 20 is silent".
 */
import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

interface Tool {
  RATE: number;
  engine(): Promise<unknown>;
  render(m: unknown, file: Uint8Array, seconds: number, order?: number, row?: number): [Float32Array, Float32Array];
}

it.each([['cold-static-halo', 4, 33], ['awake', 8, 5]])('%s rendered from the middle sounds from the first moment', async (name, order, row) => {
  const { engine, render, RATE } = await import(/* @vite-ignore */ path.resolve('tools/riddim-softsynths/round2/hybrid.mjs')) as Tool;
  const song = new Uint8Array(fs.readFileSync(`public/data/songs/amiga-hybrid/${name}.hyb`));
  const [left] = render(await engine(), song, 0.25, order, row);
  expect(left.subarray(0, Math.round(RATE * 0.1)).some((y) => Math.abs(y) > 1e-3)).toBe(true);
}, 60_000);
