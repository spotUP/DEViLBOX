/** The pattern order showed an EMS sample restart (F) as a speed, and never showed the speed EMS sets with 9. */
import { afterEach, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { PatternOrderList } from '../PatternOrderList';
import { useFormatStore } from '@stores/useFormatStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useTransportStore } from '@stores/useTransportStore';
import type { Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';

afterEach(() => { cleanup(); useFormatStore.setState({ uadePatternLayout: null }); });

/** The speed badge of an order whose one pattern opens with this effect. */
function badge(effTyp: number, eff: number, formatId?: string): string | null {
  const row = { note: 0, instrument: 0, volume: 0, effTyp, eff, effTyp2: 0, eff2: 0 } as TrackerCell;
  const pattern = { id: 'p', name: 'p', length: 1, channels: [{ id: 'c', name: 'c', rows: [row] }], importMetadata: { sourceFormat: 'MOD' } } as unknown as Pattern;
  useTrackerStore.setState({ patterns: [pattern], patternOrder: [0], currentPositionIndex: 0, currentPatternIndex: 0 });
  useTransportStore.setState({ speed: 6 });
  useFormatStore.setState({ uadePatternLayout: formatId ? { formatId } as UADEPatternLayout : null });
  const text = render(<PatternOrderList />).container.textContent ?? '';
  cleanup();
  return /S:(\d+)/.exec(text)?.[1] ?? null;
}

it('the speed shown for a position is the one the format sets', () => {
  expect(badge(0xF, 3)).toBe('3');
  expect(badge(0xF, 3, 'ems')).toBeNull();
  expect(badge(9, 3, 'ems')).toBe('4');
});
