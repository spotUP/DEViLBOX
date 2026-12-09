import { describe, it, expect } from 'vitest';
import { createChannelRowsClock, createRowProgressClock } from '../rowProgressClock';

// Owner 2026-12-09: with Smooth Scrolling on, a song a WASM engine plays scrolled in whole rows
// except while a scratch ran (its play head carried a sub-row offset); the engine's row did not.
describe('rowProgressClock', () => {
  it('gives sub-row progress between the whole rows an engine reports', () => {
    const c = createRowProgressClock();
    for (let r = 0; r < 4; r++) c.update(r, r * 120);
    expect(c.update(3, 360 + 30)).toBeCloseTo(0.25, 2);
    expect(c.update(3, 360 + 90)).toBeCloseTo(0.75, 2);
    expect(c.update(4, 480)).toBe(0);
  });

  it('keeps the scratch play head sub-row place across the handover', () => {
    const c = createRowProgressClock();
    for (let r = 0; r < 4; r++) c.update(r, r * 100);
    c.hold(10, 0.6, 5000);
    expect(c.update(10, 5000)).toBeCloseTo(0.6, 2);
    expect(c.update(10, 5020)).toBeCloseTo(0.8, 2);
  });

  it('does not measure a row length from a jump or a stall', () => {
    const c = createRowProgressClock();
    for (let r = 0; r < 4; r++) c.update(r, r * 100);
    c.update(40, 3000); // seek after a long pause
    expect(c.update(40, 3050)).toBeCloseTo(0.5, 2);
  });
});

describe('createChannelRowsClock (TFMX per-column rows between reports)', () => {
  it('runs each column on at its reported speed, capped, and takes rewinds as is', () => {
    const clock = createChannelRowsClock(50);
    clock([0, -1, 4], 0);
    const second = [0.2, -1, 4.2];
    expect(clock(second, 20)).toEqual(second);
    const mid = clock(second, 30); // 10 ms on at 0.01 rows/ms
    expect(mid[0]).toBeCloseTo(0.3);
    expect(mid[1]).toBe(-1);
    expect(mid[2]).toBeCloseTo(4.3);
    expect(clock(second, 500)[0]).toBeCloseTo(0.7); // at most 50 ms ahead
    const rewound = [0, -1, 4.4];
    clock(rewound, 520);
    expect(clock(rewound, 530)[0]).toBe(0); // loop back: no speed carried over
  });
});
