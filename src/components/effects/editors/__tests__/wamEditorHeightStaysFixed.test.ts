/**
 * The WAM editor container keeps its height.
 *
 * Owner, 2026-12-16: "ts9 overdrive master fx keeps growing its container
 * downwards". The TS9 GUI fills its container; the fit measured it, wrote
 * height + 8 px to the container, and the container's ResizeObserver ran the
 * fit again. This drives that observer loop with a GUI that fills its container.
 */
import { describe, it, expect } from 'vitest';
import { createWamGuiFitState, wamFitNeeded, wamNoScaleHeight } from '../wamGuiFit';

/** One observer pass of the editor's 1:1 fit; returns the new container height. */
function observerPass(state: ReturnType<typeof createWamGuiFitState>, width: number, containerH: number): number {
  if (!wamFitNeeded(state, width)) return containerH;
  return wamNoScaleHeight(state, () => containerH) ?? containerH;
}

describe('WAM editor container with a GUI that fills it', () => {
  it('stays the same height over many resize-observer passes', () => {
    const state = createWamGuiFitState();
    let h = 200;
    const heights: number[] = [];
    for (let i = 0; i < 20; i++) { h = observerPass(state, 600, h); heights.push(h); }
    expect(new Set(heights)).toEqual(new Set([208]));
  });

  it('keeps the measured height when the width changes', () => {
    const state = createWamGuiFitState();
    let h = observerPass(state, 600, 200);
    h = observerPass(state, 700, h);
    h = observerPass(state, 500, h);
    expect(h).toBe(208);
  });

  it('fits again when the width changes', () => {
    const state = createWamGuiFitState();
    expect(wamFitNeeded(state, 600)).toBe(true);
    expect(wamFitNeeded(state, 600)).toBe(false);
    expect(wamFitNeeded(state, 640)).toBe(true);
  });
});
