import { describe, it, expect } from 'vitest';
import {
  clampOrderMatrixHeight, ORDER_MATRIX_DEFAULT_HEIGHT, ORDER_MATRIX_MIN_HEIGHT, PATTERN_EDITOR_MIN_HEIGHT,
} from '../orderMatrixHeight';
import { useUIStore } from '@stores/useUIStore';

describe('order matrix height', () => {
  it('clamps to the matrix minimum and leaves the pattern editor its minimum', () => {
    expect(clampOrderMatrixHeight(10)).toBe(ORDER_MATRIX_MIN_HEIGHT);
    expect(clampOrderMatrixHeight(900, 700)).toBe(700 - PATTERN_EDITOR_MIN_HEIGHT);
    expect(clampOrderMatrixHeight(333.4, 700)).toBe(333);
  });

  it('reads garbage as the default', () => {
    expect(clampOrderMatrixHeight(undefined)).toBe(ORDER_MATRIX_DEFAULT_HEIGHT);
    expect(clampOrderMatrixHeight('300')).toBe(ORDER_MATRIX_DEFAULT_HEIGHT);
    expect(clampOrderMatrixHeight(Number.NaN)).toBe(ORDER_MATRIX_DEFAULT_HEIGHT);
  });

  it('is persisted, clamped on write and on read', () => {
    const { setOrderMatrixHeight } = useUIStore.getState();
    setOrderMatrixHeight(5000, 600);
    expect(useUIStore.getState().orderMatrixHeight).toBe(600 - PATTERN_EDITOR_MIN_HEIGHT);

    const opts = useUIStore.persist.getOptions();
    const saved = opts.partialize!(useUIStore.getState()) as Record<string, unknown>;
    expect(saved.orderMatrixHeight).toBe(600 - PATTERN_EDITOR_MIN_HEIGHT);

    const current = useUIStore.getState();
    expect(opts.merge!({ orderMatrixHeight: 2 }, current).orderMatrixHeight).toBe(ORDER_MATRIX_MIN_HEIGHT);
    expect(opts.merge!({}, current).orderMatrixHeight).toBe(current.orderMatrixHeight);
    setOrderMatrixHeight(ORDER_MATRIX_DEFAULT_HEIGHT);
  });
});
