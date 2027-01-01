/**
 * Owner on the iPhone, 1 January 2027: "Tapping columns on mobile to move the cursor there often fails". The tap had
 * a layout of its own (first channel at the left edge, row 0 at the top, scale 1); the long press used the grid's.
 * The real PatternEditorCanvas on a phone, scrolled down and to a later channel, tapped along one row.
 */
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Msg = { type: string; scale?: number; uiState?: { rowHeight: number }; channelLayout?: { offsets: number[]; widths: number[] } };
const posted: Msg[] = [];
vi.mock('@engine/renderer/OffscreenBridge', () => ({ TrackerOffscreenBridge: class { constructor(_f: unknown, _o: unknown) {} post(m: Msg) { posted.push(m); } dispose() {} } }));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => new Proxy({}, { get: () => () => Promise.resolve() }) }));
vi.mock('@/engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => new Proxy({}, { get: (_t, k) => (k === 'isPlaying' ? () => false : () => undefined) }),
  peekTrackerReplayer: () => null,
}));
vi.mock('@/contexts/ResponsiveContext', async (original) => {
  const phone = { isPhone: true, isMobile: true, isTablet: false, isDesktop: false, isTouch: true, isCoarsePointer: true, isPortrait: true, isLandscape: false, width: 390, height: 660 };
  return { ...(await original<object>()), useResponsiveSafe: () => phone, useResponsive: () => phone, useResponsiveContext: () => phone };
});

import '@stores';
import { PatternEditorCanvas } from '@/components/tracker/PatternEditorCanvas';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useCursorStore } from '@stores/useCursorStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useUIStore } from '@stores/useUIStore';
import { editRowTop } from '@/lib/tracker/editRowAnchor';

const WIDTH = 390, HEIGHT = 420;

describe('a tap on the phone grid', () => {
  beforeEach(() => {
    posted.length = 0;
    HTMLCanvasElement.prototype.transferControlToOffscreen = (() => ({})) as never;
    globalThis.ResizeObserver = class {
      cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) { this.cb = cb; }
      observe(el: Element) { this.cb([{ target: el, contentRect: { width: WIDTH, height: HEIGHT } } as unknown as ResizeObserverEntry], this as never); }
      unobserve() {}
      disconnect() {}
    } as never;
  });
  afterEach(cleanup);

  it.each([100, 70])('lands on the cell under the finger, at zoom %i, scrolled to channel 6 and row 20', async (zoom) => {
    useSettingsStore.setState({ fitAllChannelsTracker: false });
    useUIStore.setState({ trackerZoom: zoom, trackerScale: zoom / 100, jingleActive: false });
    const base = useTrackerStore.getState().patterns[0];
    const channels = Array.from({ length: 8 }, (_, i) => ({ ...base.channels[i % base.channels.length], id: `ch${i}` }));
    useTrackerStore.setState({ patterns: [{ ...base, channels }], currentPatternIndex: 0 });
    useCursorStore.getState().moveCursorToRow(20);
    useCursorStore.getState().moveCursorToChannelAndColumn(5, 'note');
    const view = render(<div style={{ width: WIDTH, height: HEIGHT }}><PatternEditorCanvas /></div>);
    await act(async () => { await new Promise((r) => setTimeout(r, 120)); });
    const target = view.container.querySelector('canvas')!.parentElement!;
    const rowH = [...posted].reverse().find((m) => m.uiState)!.uiState!.rowHeight;
    const y = editRowTop(HEIGHT, rowH, HEIGHT) + rowH * 3.5; // three rows under the edit row

    const touch = (x: number) => ({ touches: [{ clientX: x, clientY: y }], changedTouches: [{ clientX: x, clientY: y }] });
    const seen = new Set<string>();
    for (let x = 60; x < WIDTH; x += 15) {
      const place = async (hold: number) => {
        act(() => { useCursorStore.getState().clearSelection(); useCursorStore.getState().moveCursorToRow(20); useCursorStore.getState().moveCursorToChannelAndColumn(5, 'note'); });
        fireEvent.touchStart(target, touch(x));
        await act(async () => { await new Promise((r) => setTimeout(r, hold)); });
        fireEvent.touchEnd(target, touch(x));
        const { rowIndex, channelIndex, columnType } = useCursorStore.getState().cursor;
        return { rowIndex, channelIndex, columnType };
      };
      const tapped = await place(5);
      expect(tapped.rowIndex, `row at x ${x}`).toBe(23);
      expect(tapped.channelIndex, `channel at x ${x}`).toBeGreaterThanOrEqual(3); // channel 6 is in view, not channel 1
      seen.add(tapped.columnType);
      if (x % 60 === 0) expect(tapped, `as the long press at x ${x}`).toEqual(await place(520));
    }
    expect(seen.size, 'several columns are reached').toBeGreaterThan(2);
  }, 30_000);
});
