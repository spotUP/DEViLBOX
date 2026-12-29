/**
 * Owner 2026-12-29: "Scroll is not smooth" (awake.hyb, no WebGL2, the grid drawn 60 times a second). Measured in
 * the tab: inside a row the grid moved 2.0 px a frame, at every row change 1 or 3 px in turn. The row clock began
 * each row at the frame that first saw it, and a frame sees a new row 0 to one frame late: a 108.3 ms row is 6.5
 * frames, so rows were 6 and 7 frames long in turn.
 */
import { describe, expect, it } from 'vitest';
import { createRowProgressClock, rowAhead } from '../rowProgressClock';

/** Grid steps (rows) per frame, for a play head of `rowMs` a row seen every `frameMs`, after `skipMs` of settling. */
function drawnSteps(rowMs: number, frameMs: number, lateMs: (frame: number) => number = () => 0, skipMs = 3000): number[] {
  const clock = createRowProgressClock();
  const steps: number[] = [];
  let last = 0;
  for (let f = 0; f * frameMs < skipMs + 4000; f++) {
    const now = 1000 + f * frameMs;
    const engineRow = Math.max(0, Math.floor((f * frameMs - lateMs(f)) / rowMs));
    const at = rowAhead(engineRow, clock.update(engineRow, now), Infinity);
    const position = at.row + at.progress;
    if (f * frameMs >= skipMs) steps.push(position - last);
    last = position;
  }
  return steps.slice(1);
}

const spread = (steps: number[], ideal: number) => Math.max(...steps.map((s) => Math.abs(s - ideal))) / ideal;

describe('pattern scroll moves the same distance every frame', () => {
  it('at 60 frames a second over rows of 6.5 frames (awake.hyb)', () => {
    expect(spread(drawnSteps(108.33, 1000 / 60), (1000 / 60) / 108.33)).toBeLessThan(0.1);
  });
  it('at 120 and 50 frames a second, and at a row length no frame rate divides', () => {
    expect(spread(drawnSteps(108.33, 1000 / 120), (1000 / 120) / 108.33)).toBeLessThan(0.1);
    expect(spread(drawnSteps(108.33, 20), 20 / 108.33)).toBeLessThan(0.1);
    expect(spread(drawnSteps(97.1, 1000 / 60), (1000 / 60) / 97.1)).toBeLessThan(0.1);
  });
  it('when the row reports reach the page up to 8 ms late', () => {
    expect(spread(drawnSteps(108.33, 1000 / 60, (f) => (f * 7) % 9), (1000 / 60) / 108.33)).toBeLessThan(0.15);
  });
  it('never moves backwards', () => {
    expect(Math.min(...drawnSteps(108.33, 1000 / 60, (f) => (f * 7) % 9, 0))).toBeGreaterThanOrEqual(0);
  });
  it('follows a tempo change within two seconds', () => {
    const clock = createRowProgressClock();
    let now = 0;
    for (let r = 0; r < 20; r++, now += 120) clock.update(r, now);
    for (let r = 20; r < 53; r++, now += 60) clock.update(r, now); // 2 s of the new tempo
    expect(clock.update(52, now - 60 + 30)).toBeCloseTo(0.5, 1);
  });
});

describe('rowAhead', () => {
  it('stays on the previous row while an early report is ahead of the clock, but never before the first row', () => {
    const early = rowAhead(5, -0.25, 64);
    expect(early.row).toBe(4);
    expect(early.progress).toBeCloseTo(0.75);
    expect(rowAhead(0, -0.25, 64)).toEqual({ row: 0, progress: 0 });
  });
  it('shows the next row once the clock passed the end of a row, but holds at the last row of the pattern', () => {
    expect(rowAhead(5, 0.4, 64)).toEqual({ row: 5, progress: 0.4 });
    const next = rowAhead(5, 1.25, 64);
    expect(next.row).toBe(6);
    expect(next.progress).toBeCloseTo(0.25);
    expect(rowAhead(63, 1.25, 64)).toEqual({ row: 63, progress: 1 });
  });
});
