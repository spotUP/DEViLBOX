/**
 * The sample editor's playhead wraps when the audio wraps.
 *
 * Owner report 2026-12-12: "i hear it looping before i see it looping". A keyboard note recorded
 * its attack at speed 1 whatever key was played, so a note above the base note looped audibly
 * before the playhead reached the loop end; and the playhead derived its phase from the attack
 * with the loop as it is now, so a handle dragged while the note sounded moved the audio's wrap
 * but not the playhead's. Audio wrap (Web Audio): the source reaches loopEnd after
 * loopEnd / rate wall seconds, then every (loopEnd - loopStart) / rate.
 */
import { describe, it, expect } from 'vitest';
import { advanceLoopPlayhead, type LoopPlayhead, type LoopType } from '../sampleLoopView';

const FRAME = 1 / 240;

/** Wall times (s) at which the playhead jumps back, stepped per animation frame. */
function wrapTimes(rate: number, seconds: number, loop: (t: number) => { s: number; e: number; type: LoopType }): number[] {
  let head: LoopPlayhead = { pos: 0, dir: 1 };
  const wraps: number[] = [];
  for (let t = FRAME; t <= seconds; t += FRAME) {
    const l = loop(t);
    const next = advanceLoopPlayhead(head, FRAME * rate, l.s, l.e, l.type);
    if (next.pos < head.pos && next.dir === 1 && head.dir === 1) wraps.push(t);
    if (next.dir !== head.dir) wraps.push(t);
    head = next;
  }
  return wraps;
}

describe('advanceLoopPlayhead', () => {
  it('forward loop: wraps at loopEnd / rate, then every region / rate, at any note speed', () => {
    for (const rate of [0.5, 1, 2, 3.7]) {
      const wraps = wrapTimes(rate, 3, () => ({ s: 0.2, e: 0.6, type: 'forward' }));
      const expected = [0, 1, 2].map((k) => (0.6 + k * 0.4) / rate).filter((t) => t <= 3);
      expect(wraps.length).toBeGreaterThanOrEqual(expected.length);
      expected.forEach((t, i) => expect(Math.abs(wraps[i] - t)).toBeLessThanOrEqual(FRAME + 1e-9));
    }
  });

  it('ping-pong: reverses at loopEnd / rate, turns forward a region later', () => {
    const wraps = wrapTimes(2, 1.5, () => ({ s: 0.2, e: 0.6, type: 'pingpong' }));
    [0.3, 0.5, 0.7].forEach((t, i) => expect(Math.abs(wraps[i] - t)).toBeLessThanOrEqual(FRAME + 1e-9));
  });

  it('a loop end dragged in mid-note moves the next wrap like the audio', () => {
    // Loop end 0.6 -> 0.4 at t=0.7 (position 0.3 into the loop phase is 0.2 + 0.1 = 0.3 < 0.4).
    const wraps = wrapTimes(1, 1.2, (t) => ({ s: 0.2, e: t < 0.7 ? 0.6 : 0.4, type: 'forward' }));
    // 0.6 (first wrap), position 0.3 at 0.7, reaches new end 0.4 at 0.8, then every 0.2.
    [0.6, 0.8, 1.0].forEach((t, i) => expect(Math.abs(wraps[i] - t)).toBeLessThanOrEqual(FRAME + 1e-9));
  });

  it('no loop: runs straight past the end', () => {
    expect(advanceLoopPlayhead({ pos: 0.9, dir: 1 }, 0.2, 0.2, 0.6, 'off').pos).toBeCloseTo(1.1);
  });
});
