// Constant-time SID 303 slides: the planner gives each slide interval its own speed row and leaves other slides alone.
import { describe, expect, it } from 'vitest';
import { planSid303Slides, sid303SlideSpeed, type SlideSong } from '../sid303Slides';

const cell = (note: number | null, ins = 0, cmd = 0, data = 0) => [note === null ? 0xbd : 0x60 + note, ins, cmd, data];

function song(): SlideSong {
  // Pattern 0 on channel 1: SID 303 (instruments 1-4) C-2, slide to D-2, slide to C-3. Pattern 1 on channel 2:
  // instrument 9 (not a SID 303) slides with speed row 1, its own instrument speed pointer.
  const p0 = [cell(24, 1), cell(26, 0, 3, 1), cell(36, 0, 3, 1), cell(null)].flat();
  const p1 = [cell(24, 9), cell(36, 0, 3, 1)].flat();
  const speedLeft = new Uint8Array(255), speedRight = new Uint8Array(255);
  speedLeft[0] = 0x02; speedRight[0] = 0xaa;
  const speedPtrs = Array<number>(64).fill(0);
  speedPtrs[1] = 1; speedPtrs[9] = 1;
  return {
    orders: [Uint8Array.from([0, 0xff]), Uint8Array.from([1, 0xff]), Uint8Array.from([0xff])],
    patterns: new Map([[0, { length: 4, data: Uint8Array.from(p0) }], [1, { length: 2, data: Uint8Array.from(p1) }]]),
    speedLeft, speedRight, speedPtrs, slideFrames: new Map([1, 2, 3, 4].map((i) => [i, 5])),
  };
}

function apply(s: SlideSong, plan: ReturnType<typeof planSid303Slides>): void {
  for (const [row, l, r] of plan.rows) { (s.speedLeft as Uint8Array)[row] = l; (s.speedRight as Uint8Array)[row] = r; }
  for (const c of plan.cells) { const d = s.patterns.get(c.pattern)!.data; d[c.row * 4 + 2] = c.command; d[c.row * 4 + 3] = c.data; }
}

describe('SID 303 constant-time slides', () => {
  it('gives each SID 303 interval its own speed row; other slides and the set row stay', () => {
    const s = song();
    const plan = planSid303Slides(s);
    expect(plan.rows).toEqual([
      [1, sid303SlideSpeed(24, 26, 5) >> 8, sid303SlideSpeed(24, 26, 5) & 0xff],
      [2, sid303SlideSpeed(26, 36, 5) >> 8, sid303SlideSpeed(26, 36, 5) & 0xff],
    ]);
    expect(plan.cells).toEqual([{ pattern: 0, row: 1, command: 3, data: 2 }, { pattern: 0, row: 2, command: 3, data: 3 }]);
    apply(s, plan);
    expect(planSid303Slides(s)).toMatchObject({ rows: [], cells: [] }); // a second retime writes nothing
  });

  it('a wider interval gets a faster speed in proportion to its frequency distance', () => {
    expect(sid303SlideSpeed(24, 36, 5)).toBeGreaterThan(5 * sid303SlideSpeed(24, 26, 5));
  });

  it('a Slide Time change frees the rows no cell uses any more', () => {
    const s = song();
    apply(s, planSid303Slides(s));
    s.slideFrames = new Map([1, 2, 3, 4].map((i) => [i, 10]));
    const plan = planSid303Slides(s);
    apply(s, plan);
    expect(planSid303Slides(s)).toMatchObject({ rows: [], cells: [] });
    expect([s.speedLeft[1] << 8 | s.speedRight[1], s.speedLeft[2] << 8 | s.speedRight[2]]).toEqual([sid303SlideSpeed(24, 26, 10), sid303SlideSpeed(26, 36, 10)]);
  });
});
