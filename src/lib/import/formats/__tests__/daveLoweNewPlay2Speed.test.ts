/**
 * Dave Lowe New second format (Super Street Fighter II set) plays through Play_2 (Dave Lowe New_v2.asm lbC009C88):
 * a frame counter runs against the speed long Init_2 loads into lbL0097D0, and every (speed+1)th frame the sequencer
 * is skipped (lbW0097D4). The grid used 125 BPM (one processed tick per 50 Hz frame), so m-bison (speed 4) ran 25% fast.
 *
 * Invariant: grid = audio time. The grid's duration for a channel (rows * speed * 2.5 / BPM seconds) equals the
 * frames the replayer needs to run the same processed ticks, within one frame.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseDaveLoweNewFile } from '../DaveLoweNewParser';

const DIR = 'public/data/songs/dave-lowe-new/Dave Lowe/';
const load = (name: string) => {
  const f = readFileSync(resolve(process.cwd(), DIR + name));
  return parseDaveLoweNewFile(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer, name);
};

/** Frames the Play_2 interrupt runs until `ticks` sequencer ticks are processed (lbC009C88: counter > speed -> skip). */
function play2Frames(ticks: number, speed: number): number {
  let counter = 0, done = 0, frames = 0;
  while (done < ticks) {
    frames++;
    counter++;
    if (counter > speed) counter = 0; // lbW0097D4 set: this frame's sequencer is skipped
    else done++;
  }
  return frames;
}

describe('Dave Lowe New Play_2 speed divider', () => {
  it.each([['m-bison.dln', 4], ['cammy.dln', 3], ['ken.dln', 50]])('%s grid time equals replayer frames (speed %i)', (name, speed) => {
    const song = load(name);
    expect(song.initialBPM).toBeCloseTo((125 * speed) / (speed + 1), 9);
    const rows = song.songPositions.reduce((n, p) => n + song.patterns[p].channels[0].rows.filter((c) => !c.dlPadding && c.dlRawDuration === undefined).length, 0);
    const ticks = rows * song.initialSpeed;
    const gridSeconds = (rows * song.initialSpeed * 2.5) / song.initialBPM;
    expect(Math.abs(gridSeconds - play2Frames(ticks, speed) / 50)).toBeLessThanOrEqual(1 / 50 + 1e-9);
  });
  it('first-format songs keep 50 Hz', () => {
    expect(load('beneathasteelsky intro.dln').initialBPM).toBe(125);
  });
});
