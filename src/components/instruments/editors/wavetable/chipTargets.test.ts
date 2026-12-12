import { describe, it, expect } from 'vitest';
import { CHIP_TARGETS, CHIP_TARGET_ORDER, chipLimitsLabel, detectChipTarget, fitsChipTarget, stepLengthPow2 } from './chipTargets';

// Width x height from third-party/furnace-master/src/engine/sysDef.cpp (waveWid, waveHei).
const FURNACE: Record<string, [number, number]> = {
  gameboy: [32, 16], fds: [64, 64], pce: [32, 32], 'namco-wsg': [32, 16], scc: [32, 256], wonderswan: [32, 16], virtualboy: [32, 64],
};

describe('chip targets', () => {
  it('lists every target in the order table', () => {
    expect([...CHIP_TARGET_ORDER].sort()).toEqual(Object.keys(CHIP_TARGETS).sort());
  });
  it.each(Object.entries(FURNACE))('%s matches Furnace', (id, [w, h]) => {
    const t = CHIP_TARGETS[id as keyof typeof CHIP_TARGETS];
    expect([t.defaultLen, t.maxLen, t.maxValue + 1]).toEqual([w, w, h]);
    expect(2 ** t.bitDepth).toBe(h);
  });
  it('detects a 64 x 64 wave as FDS and a 32 x 64 wave as Virtual Boy', () => {
    expect(detectChipTarget(64, 63)).toBe('fds');
    expect(detectChipTarget(32, 63)).toBe('virtualboy');
  });
});

describe('chip limits', () => {
  it('labels fixed and variable targets in plain words', () => {
    expect(chipLimitsLabel(CHIP_TARGETS.scc)).toBe('32 samples x 256 levels, 8-bit signed');
    expect(chipLimitsLabel(CHIP_TARGETS.n163)).toBe('4-252 samples (step 4) x 16 levels, 4-bit unsigned');
  });
  it('fits only at the chip length step and depth', () => {
    expect(fitsChipTarget(CHIP_TARGETS.gameboy, 32, 15)).toBe(true);
    expect(fitsChipTarget(CHIP_TARGETS.gameboy, 32, 31)).toBe(false);
    expect(fitsChipTarget(CHIP_TARGETS.n163, 34, 15)).toBe(false);
    expect(fitsChipTarget(CHIP_TARGETS.n163, 36, 15)).toBe(true);
  });
});

describe('stepLengthPow2', () => {
  const g = CHIP_TARGETS['generic-32x16'];
  it('doubles and halves through powers of two', () => {
    expect(stepLengthPow2(g, 32, 1)).toBe(64);
    expect(stepLengthPow2(g, 32, -1)).toBe(16);
  });
  it('moves a non-power-of-two length to the nearest power of two', () => {
    expect(stepLengthPow2(g, 48, 1)).toBe(64);
    expect(stepLengthPow2(g, 48, -1)).toBe(32);
  });
  it('stops at the target range', () => {
    expect(stepLengthPow2(g, g.maxLen, 1)).toBe(g.maxLen);
    expect(stepLengthPow2(g, g.minLen, -1)).toBe(g.minLen);
    expect(stepLengthPow2(CHIP_TARGETS.n163, 128, 1)).toBe(252);
  });
});
