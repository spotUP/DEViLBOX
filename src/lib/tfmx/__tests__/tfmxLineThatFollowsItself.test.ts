/**
 * The arrangement follows the player by the trackstep line it reports. A line the song plays twice in a row is
 * reported with the same number both times, so the view stayed in the first pass and jumped back to its start
 * (row TFMX-TIME-AXIS-BUILD, point e). The player's row going back inside the line is the sign that it began again.
 * None of the 148 local songs has such a line (scanned 2027-01-01), so the walk here holds only visits.
 */
import { describe, it, expect } from 'vitest';
import { tfmxFollowVisit } from '../tfmxTimeAxis';
import type { TfmxWalk } from '../tfmxSongWalk';

const walkOf = (steps: number[]): TfmxWalk => ({
  ticks: steps.length * 96, seconds: 0, steps: [...new Set(steps)], blocks: [], events: [], tempo: [[0, 0.02]], end: 'last step',
  visits: steps.map((step, i) => ({ step, tick: i * 96, ticks: 96, seconds: 0, played: [], patterns: [] })),
});

describe('tfmxFollowVisit on a line that follows itself', () => {
  const walk = walkOf([0, 1, 1, 1, 2, 1]);

  it('goes to the next pass when the row went back inside the line', () => {
    expect(tfmxFollowVisit(walk, 1, 1, undefined, true)).toBe(2);
    expect(tfmxFollowVisit(walk, 1, 2, undefined, true)).toBe(3);
  });

  it('stays in its pass while the row runs on', () => {
    expect(tfmxFollowVisit(walk, 1, 1)).toBe(1);
    expect(tfmxFollowVisit(walk, 1, 2, undefined, false)).toBe(2);
  });

  it('stays in the last of the passes: a row that goes back there is a seek, not a new pass', () => {
    expect(tfmxFollowVisit(walk, 1, 3, undefined, true)).toBe(3);
    expect(tfmxFollowVisit(walk, 2, 4, undefined, true)).toBe(4);
  });

  it('still finds the next visit of another line, and the first one when the song started again', () => {
    expect(tfmxFollowVisit(walk, 2, 3)).toBe(4);
    expect(tfmxFollowVisit(walk, 1, 4)).toBe(5);
    expect(tfmxFollowVisit(walk, 0, 5)).toBe(0);
  });

  it('keeps to the passes a grid pattern shows', () => {
    expect(tfmxFollowVisit(walk, 1, 1, (i) => i !== 2, true)).toBe(1);
  });
});
