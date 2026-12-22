/**
 * Owner 2026-12-22: in a song with 3 or more effect columns only the cursor's channel shows all of them; the
 * columns slide when the cursor changes channel, and the text keeps its size.
 *
 * The wiring test: the real PatternEditorCanvas, its messages to the render worker captured. The rule itself is
 * tested in lib/tracker/__tests__/shownEffectColumns.test.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup, fireEvent } from '@testing-library/react';

type Msg = { type: string; scale?: number; channelLayout?: { offsets: number[]; widths: number[]; effectCols?: number[] } };
const posted: Msg[] = [];
vi.mock('@engine/renderer/OffscreenBridge', () => ({
  TrackerOffscreenBridge: class { constructor(_f: unknown, _o: unknown) {} post(m: Msg) { posted.push(m); } dispose() {} },
}));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => new Proxy({}, { get: () => () => Promise.resolve() }) }));
vi.mock('@/engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => new Proxy({}, { get: (_t, k) => (k === 'isPlaying' ? () => false : () => undefined) }),
  peekTrackerReplayer: () => null,
}));

import '@stores';
import { PatternEditorCanvas } from '@/components/tracker/PatternEditorCanvas';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useCursorStore } from '@stores/useCursorStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useUIStore } from '@stores/useUIStore';

const WIDTH = 1300;
const CHANNELS = 8;

function song(effectCols: number) {
  const base = useTrackerStore.getState().patterns[0];
  const channels = Array.from({ length: CHANNELS }, (_, i) => {
    const ch = base.channels[i % base.channels.length];
    return { ...ch, id: `ch${i}`, collapsed: false, channelMeta: { ...ch.channelMeta, effectCols } as never, rows: ch.rows.map((r) => ({ ...r, note: 49 })) };
  });
  useTrackerStore.setState({ patterns: [{ ...base, channels }], currentPatternIndex: 0 });
}
const last = () => [...posted].reverse().find((m) => (m.type === 'init' || m.type === 'layout') && (m.channelLayout?.widths.length ?? 0) > 0)!;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });
const cursorTo = async (ch: number) => { act(() => { useCursorStore.getState().moveCursorToChannelAndColumn(ch, 'note'); }); await settle(); };
async function mount() {
  posted.length = 0;
  const view = render(<div style={{ width: WIDTH, height: 600 }}><PatternEditorCanvas /></div>);
  await settle();
  return view;
}

describe('effect columns open in the channel with the cursor', () => {
  beforeEach(() => {
    HTMLCanvasElement.prototype.transferControlToOffscreen = (() => ({})) as never;
    globalThis.ResizeObserver = class {
      cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) { this.cb = cb; }
      observe(el: Element) { this.cb([{ target: el, contentRect: { width: WIDTH, height: 600 } } as unknown as ResizeObserverEntry], this as never); }
      unobserve() {}
      disconnect() {}
    } as never;
    useSettingsStore.setState({ fitAllChannelsTracker: true, effectColumnsAtCursorOnly: true });
    useUIStore.setState({ trackerZoom: 100, trackerScale: 1, jingleActive: false });
    useCursorStore.getState().moveCursorToChannelAndColumn(0, 'note');
  });
  afterEach(cleanup);

  it('follows the cursor and keeps the text size', async () => {
    song(5);
    const view = await mount();
    const first = last();
    expect(first.channelLayout!.effectCols).toEqual([5, 1, 1, 1, 1, 1, 1, 1]);
    expect(first.channelLayout!.widths[0]).toBeGreaterThan(first.channelLayout!.widths[1]);

    await cursorTo(3);
    expect(last().channelLayout!.effectCols).toEqual([1, 1, 1, 5, 1, 1, 1, 1]);
    expect(last().channelLayout!.widths[3]).toBeGreaterThan(last().channelLayout!.widths[0]);
    expect(last().scale).toBe(first.scale);
    const header = view.container.querySelector<HTMLElement>('[data-channel-header="3"]')!;
    expect(parseFloat(header.style.width)).toBe(last().channelLayout!.widths[3]);
    expect(header.style.transitionDuration).toBe('100ms');
  });

  it('leaves the columns where they are while the pointer is down, then opens the pressed channel', async () => {
    song(5);
    const view = await mount();
    const before = last().channelLayout!;
    const canvas = view.container.querySelector('canvas')!;
    const point = { clientX: before.offsets[4] + 10, clientY: 300, button: 0, bubbles: true };
    act(() => { fireEvent.pointerDown(canvas, point); fireEvent.mouseDown(canvas, point); });
    await settle();
    expect(useCursorStore.getState().cursor.channelIndex).toBe(4);
    expect(last().channelLayout!.effectCols).toEqual(before.effectCols);
    act(() => { fireEvent.pointerUp(canvas, point); fireEvent.mouseUp(canvas, point); });
    await settle();
    expect(last().channelLayout!.effectCols![4]).toBe(5);
  });

  it('the pointer meets the drawn columns: later effect columns only in the open channel', async () => {
    song(5);
    const view = await mount();
    const canvas = view.container.querySelector('canvas')!;
    // The cursor columns met by presses spread over channel 4, each with the cursor in `from` first.
    const met = async (from: number) => {
      const columns = new Set<string>();
      for (let i = 1; i < 16; i++) {
        await cursorTo(from);
        const { offsets, widths } = last().channelLayout!;
        const point = { clientX: offsets[4] + (widths[4] * i) / 16, clientY: 300, button: 0, bubbles: true };
        act(() => { fireEvent.pointerDown(canvas, point); fireEvent.mouseDown(canvas, point); });
        const { channelIndex, columnType } = useCursorStore.getState().cursor;
        expect(channelIndex).toBe(4);
        columns.add(columnType);
        act(() => { fireEvent.pointerUp(canvas, point); fireEvent.mouseUp(canvas, point); });
      }
      return columns;
    };
    const closed = await met(0);
    expect(closed).toContain('effParam');
    expect(closed).not.toContain('effTyp2');
    expect(closed).not.toContain('effParam2');
    expect(await met(4)).toContain('effParam2');
  });

  it('does nothing with the setting off, and nothing below three effect columns', async () => {
    useSettingsStore.setState({ effectColumnsAtCursorOnly: false });
    song(5);
    let view = await mount();
    expect(last().channelLayout!.effectCols).toBeUndefined();
    expect(new Set(last().channelLayout!.widths).size).toBeLessThanOrEqual(2); // equal but for the rounding pixel
    view.unmount(); cleanup();

    useSettingsStore.setState({ effectColumnsAtCursorOnly: true });
    song(2);
    view = await mount();
    const before = last().channelLayout!;
    expect(before.effectCols).toBeUndefined();
    await cursorTo(3);
    expect(last().channelLayout!.widths).toEqual(before.widths);
  });
});
