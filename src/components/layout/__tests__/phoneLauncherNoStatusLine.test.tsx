/**
 * Phone, 30 December 2026: the Launcher held upright still ended in the desktop's status line (Row 00/63, Ch 1, note,
 * Oct 4, Mode, and Knobs and LUFS as 16 px targets), two rows that took the place of a row of clips. The Tracker, Pads
 * and DJ views had lost that line on a phone; the Launcher was left out of the list.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({ instruments: new Map() } as Record<string, unknown>, { get: (o, name) => (name in o ? o[name as string] : () => undefined) });
  return { getToneEngine: () => engine };
});
const size = vi.hoisted(() => ({ isPhone: true, isCoarsePointer: true, width: 390, height: 660 }));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size, useResponsive: () => size }));

import { StatusBar } from '../StatusBar';
import { useUIStore } from '@/stores/useUIStore';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

afterEach(() => { cleanup(); Object.assign(size, { isPhone: true, width: 390, height: 660 }); });

const line = (view: string) => {
  useUIStore.setState({ activeView: view as never });
  return (render(<StatusBar />).container.querySelector('[data-status-bar]')?.getAttribute('class') ?? '').split(/\s+/);
};

describe('the status line of a phone', () => {
  it.each(['launcher', 'tracker', 'drumpad', 'dj'])('is not shown under the %s view, upright or sideways', (view) => {
    expect(line(view)).toContain('hidden');
    cleanup();
    Object.assign(size, { width: 844, height: 390 });
    expect(line(view)).toContain('hidden');
  });

  it('a desktop keeps it under the Launcher', () => {
    Object.assign(size, { isPhone: false, width: 1280, height: 800 });
    const classes = line('launcher');
    expect(classes).not.toContain('hidden');
    expect(classes).toContain('flex');
  });
});
