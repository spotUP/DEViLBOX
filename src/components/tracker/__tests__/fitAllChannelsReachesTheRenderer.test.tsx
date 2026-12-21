/**
 * FIT-ALL-CHANNELS (owner 2026-10-14): a song with many channels scrolled
 * sideways in the tracker. The pattern view now shrinks its text so every
 * channel fits the width (Settings: "Fit all channels in the tracker", on by
 * default), down to the smallest readable text (MIN_FIT_SCALE, owner 2026-12-21);
 * past that the pattern scrolls sideways. A manual zoom turns the fit off.
 *
 * The one wiring test: the real PatternEditorCanvas, its messages to the render
 * worker captured. The pure fit maths lives in fitChannelScale.test.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';

type Msg = {
  type: string; scale?: number;
  channelLayout?: { offsets: number[]; widths: number[] };
  uiState?: { rowHeight: number };
};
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
import { MIN_FIT_SCALE } from '@/components/tracker/channelLayout';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useUIStore } from '@stores/useUIStore';
import { useAutomationStore } from '@stores/useAutomationStore';

const WIDTH = 1900; // narrower than 10 channels at full size, wider than they need at the font floor (12 px)
/** The container width jsdom reports; a test may narrow it. */
let width = WIDTH;

function withChannels(n: number) {
  const base = useTrackerStore.getState().patterns[0];
  const channels = Array.from({ length: n }, (_, i) => ({ ...base.channels[i % base.channels.length], id: `ch${i}` }));
  useTrackerStore.setState({ patterns: [{ ...base, channels }], currentPatternIndex: 0 });
}

/** The scale the worker was last told: init, then any 'layout' message. */
function workerScale(): number {
  let s = 1;
  for (const m of posted) {
    if (m.type === 'init' || m.type === 'layout') s = m.scale ?? 1;
  }
  return s;
}
/** The row height the worker was last told: in init, or a later layout message. */
function lastRowHeight(): number {
  return posted.filter((m) => (m.type === 'init' || m.type === 'layout') && m.uiState !== undefined).pop()!.uiState!.rowHeight;
}
function lastLayout() {
  const m = [...posted].reverse().find((x) => (x.type === 'init' || x.type === 'layout') && x.channelLayout !== undefined && x.channelLayout.widths.length > 0);
  return m!.channelLayout!;
}

async function mount() {
  posted.length = 0;
  const view = render(<div style={{ width, height: 600 }}><PatternEditorCanvas /></div>);
  await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
  return view;
}

describe('the tracker pattern view fits every channel to the width', () => {
  beforeEach(() => {
    HTMLCanvasElement.prototype.transferControlToOffscreen = (() => ({})) as never;
    // jsdom has no layout: report the canvas container at WIDTH x 600.
    globalThis.ResizeObserver = class {
      cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) { this.cb = cb; }
      observe(el: Element) { this.cb([{ target: el, contentRect: { width, height: 600 } } as unknown as ResizeObserverEntry], this as never); }
      unobserve() {}
      disconnect() {}
    } as never;
    width = WIDTH;
    useSettingsStore.setState({ fitAllChannelsTracker: true });
    useUIStore.setState({ trackerZoom: 100, trackerScale: 1, jingleActive: false });
  });
  afterEach(cleanup);

  it('10 channels shrink to fit; 4 grow to fill the width (capped at 2); a manual zoom turns the fit off', async () => {
    withChannels(10);
    let view = await mount();
    const scale = workerScale();
    expect(scale).toBeLessThan(1);
    expect(scale).toBeGreaterThan(MIN_FIT_SCALE);
    const layout = lastLayout();
    const end = layout.offsets[9] + layout.widths[9];
    expect(layout.offsets).toHaveLength(10);
    expect(end).toBeLessThanOrEqual(WIDTH); // every channel on screen, no sideways scroll
    expect(useUIStore.getState().trackerScale).toBe(scale); // rows shrink with it
    expect(lastRowHeight()).toBe(Math.round(24 * scale));
    view.unmount(); cleanup();

    withChannels(4);
    view = await mount();
    expect(workerScale()).toBe(2); // owner 2026-12-10: few channels grow to fill the width, capped at ZOOM_MAX_PERCENT
    view.unmount(); cleanup();

    withChannels(12);
    act(() => { useUIStore.getState().setTrackerZoom(110); });
    expect(useSettingsStore.getState().fitAllChannelsTracker).toBe(false);
    view = await mount();
    // Fit off: the pattern is drawn at the zoom (fonts, columns and rows), not just taller rows.
    expect(workerScale()).toBe(1.1);
    expect(useUIStore.getState().trackerScale).toBe(1.1);
    expect(lastRowHeight()).toBe(Math.round(24 * 1.1));
    expect(lastLayout().offsets[11] + lastLayout().widths[11]).toBeGreaterThan(WIDTH); // scrolls as before
    view.unmount(); cleanup();

    // Zoomed out by hand below the fit floor: the slider's range goes lower than the fit does.
    act(() => { useUIStore.getState().setTrackerZoom(50); });
    view = await mount();
    expect(workerScale()).toBe(0.5);
  });

  // Owner 2026-12-21: "the fit mode needs to stay within readable text size". This replaces the 2026-10-20
  // rule that every channel is on screen however small the text gets.
  it('10 channels in an 850 px editor stop at the smallest readable text and scroll, for a song and for the jingle', async () => {
    width = 850; // 10 channels would need text smaller than 12 px here
    for (const jingle of [false, true]) {
      act(() => { useUIStore.getState().setJingleActive(jingle); });
      withChannels(10);
      const view = await mount();
      expect(workerScale()).toBe(MIN_FIT_SCALE);
      const layout = lastLayout();
      expect(layout.offsets).toHaveLength(10);
      expect(layout.offsets[9] + layout.widths[9]).toBeGreaterThan(width); // past the right edge: scrolls
      view.unmount(); cleanup();
    }
    act(() => { useUIStore.getState().setJingleActive(false); });
  });

  it('the startup jingle drops the automation lanes from the channel widths', async () => {
    width = 400; // fit off and too narrow to stretch: the widths are the channels' own
    useSettingsStore.setState({ fitAllChannelsTracker: false });
    withChannels(10);
    // A channel reserves lane width only while it has a lane in use (automationLaneReserve).
    act(() => { for (let ch = 0; ch < 10; ch++) useAutomationStore.getState().addActiveParameter(ch, 'cutoff'); });
    act(() => { useUIStore.setState({ showAutomationLanes: true }); });
    let view = await mount();
    const withLanes = lastLayout().widths[0];
    view.unmount(); cleanup();

    act(() => { useUIStore.setState({ showAutomationLanes: false }); });
    view = await mount();
    const noLanes = lastLayout().widths[0];
    view.unmount(); cleanup();
    expect(withLanes).toBeGreaterThan(noLanes);

    act(() => { useUIStore.setState({ showAutomationLanes: true, jingleActive: true }); });
    view = await mount();
    expect(lastLayout().widths[0]).toBe(noLanes);
    view.unmount(); cleanup();
    act(() => { useUIStore.setState({ showAutomationLanes: false, jingleActive: false }); });
    act(() => { useAutomationStore.setState({ channelLanes: new Map() }); });
  });
});
