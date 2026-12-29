/**
 * Owner decisions 2026-12-20 and 2026-12-25: a tablet gets the touch layout with side panels (mockup
 * `?mobile-mock`, tracker-a), not the desktop tree beside the rail. Measured before: 82 of 92 controls
 * (820x1180) and 93 of 100 (1180x820) were under 44 px.
 *
 * Also the behaviour test of "the grid takes the phone channel window": the grid itself follows the cursor's
 * channel (TrackerView never had to hand it a window; the props were not read).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

interface Size { isPhone: boolean; isMobile: boolean; isCoarsePointer: boolean; isWide: boolean; width: number; height: number }
const DESKTOP: Size = { isPhone: false, isMobile: false, isCoarsePointer: false, isWide: true, width: 1440, height: 900 };
const size = vi.hoisted((): Size => ({ isPhone: false, isMobile: false, isCoarsePointer: false, isWide: true, width: 1440, height: 900 }));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size, useResponsive: () => size }));

type Msg = { type: string; x?: number };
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
import { ResponsivePanel } from '@components/layout/responsive/ResponsivePanel';
import { MobilePanelBar } from '@components/layout/responsive/MobilePanelBar';
import { trackerTouchLayout } from '../mobile/trackerTouchLayout';
import { DOCK_HEIGHT_KEY, MobilePatternInput } from '../mobile/MobilePatternInput';
import { useEditorStore } from '@stores/useEditorStore';
import { phoneChannelScroll } from '@/lib/tracker/visibleChannels';
import { isTouchTablet } from '@hooks/useBreakpoint';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useCursorStore } from '@stores/useCursorStore';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';

const tablet = (width: number, height: number): Size => ({ isPhone: false, isMobile: false, isCoarsePointer: true, isWide: width >= 900, width, height });
const phone = (width: number, height: number): Size => ({ isPhone: true, isMobile: width < 640, isCoarsePointer: true, isWide: false, width, height });
const be = (s: Size) => { Object.assign(size, s); };
const SRC = readFileSync(join(process.cwd(), 'src/components/tracker/TrackerView.tsx'), 'utf-8');

afterEach(() => { cleanup(); be(DESKTOP); useMobilePanelStore.setState({ panels: [], openPanelId: null }); });

describe('which layout the tracker takes', () => {
  it('a tablet is a touch screen that is not a phone', () => {
    expect(isTouchTablet(tablet(820, 1180))).toBe(true);
    expect(isTouchTablet(phone(844, 390))).toBe(false);
    expect(isTouchTablet(DESKTOP)).toBe(false);
  });

  it('upright tablets: dock under the grid, side column 240 px', () => {
    for (const [w, h] of [[768, 1024], [820, 1180]]) {
      expect(trackerTouchLayout(tablet(w, h)), `${w}x${h}`).toEqual({ touch: true, dock: 'bottom', sidePanels: 'narrow' });
    }
  });

  it('tablets held sideways: dock under the grid, side column 320 px', () => {
    for (const [w, h] of [[1024, 768], [1180, 820]]) {
      expect(trackerTouchLayout(tablet(w, h)), `${w}x${h}`).toEqual({ touch: true, dock: 'bottom', sidePanels: 'wide' });
    }
  });

  it('the phone keeps part 1 and the desktop gets nothing', () => {
    expect(trackerTouchLayout(phone(390, 844))).toEqual({ touch: true, dock: 'bottom', sidePanels: 'none' });
    expect(trackerTouchLayout(phone(844, 390))).toEqual({ touch: true, dock: 'keys', sidePanels: 'none' });
    expect(trackerTouchLayout(DESKTOP)).toEqual({ touch: false, dock: 'none', sidePanels: 'none' });
  });

  it('TrackerView draws the transport bar, the dock and the side column from that one rule', () => {
    expect(SRC).toContain('const touchLayout = trackerTouchLayout(responsive);');
    expect(SRC).toContain('{touchLayout.touch && !responsive.isPhone && (\n        <MobileTransportBar');
    expect(SRC).toContain('const inputDockShown = touchLayout.touch && mobileInput.inputShown;');
    const open = SRC.indexOf('<aside data-tablet-side-panels');
    expect(open).toBeGreaterThan(-1);
    const side = SRC.slice(open, SRC.indexOf('</aside>', open));
    expect(side).toContain('<PatternOrderSidebar />');
    expect(side).toContain('{instrumentList}');
    // Rows at finger size, and the column keeps its width free in the tracker.
    expect(side).toContain('[&_button]:min-h-[44px]');
    expect(side).toContain('[&_.instrument-list-item]:min-h-[44px]');
    expect(SRC).toContain("touchLayout.sidePanels === 'wide' ? 'relative pr-80'");
    // The desktop order strip and instrument column are not drawn a second time.
    expect(SRC).toContain("viewMode === 'tracker' && !sidePanels && (\n          <ResponsivePanel id=\"pattern-order\"");
    expect(SRC).toContain('{isWide && !sidePanels && (\n          <ResponsivePanel id="instrument-list"');
  });

  it('every tracker panel with small controls says what it does on a tablet', () => {
    for (const id of ['toolbar', 'instrument-knobs', 'pattern-options', 'pitch']) {
      expect(SRC, id).toMatch(new RegExp(`<ResponsivePanel id="${id}"[^>]* tablet="sheet"`));
    }
    expect(SRC).toMatch(/<ResponsivePanel id="editor-controls"[^>]* tablet="collapse"/);
  });
});

describe('the input dock under the grid of a tablet', () => {
  const noop = () => {};
  afterEach(() => { localStorage.removeItem(DOCK_HEIGHT_KEY); useCursorStore.setState((s) => ({ cursor: { ...s.cursor, columnType: 'note' } })); });

  it('is the folding piano of the phone: notes, hex keys on a value column, and the fold is remembered', () => {
    be(tablet(820, 1180));
    useEditorStore.setState({ currentOctave: 3 });
    const notes: number[] = [];
    const values: number[] = [];
    const draw = () => render(<MobilePatternInput onNoteInput={(n) => notes.push(n)} onHexInput={(v) => values.push(v)} onDelete={noop} onCopy={noop} onCut={noop} onPaste={noop} />);
    const first = draw();
    fireEvent.click(screen.getByRole('button', { name: 'F#3' }));
    act(() => useCursorStore.setState((s) => ({ cursor: { ...s.cursor, columnType: 'effParam' } })));
    fireEvent.click(screen.getByRole('button', { name: 'Hex A' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hex E' }));
    expect(notes).toEqual([43]);
    expect(values).toEqual([10, 14]);
    fireEvent.click(screen.getByRole('button', { name: 'Hide keys' }));
    expect(screen.queryByRole('button', { name: 'Hex A' })).toBeNull();
    first.unmount();
    draw();
    expect(screen.getByRole('button', { name: 'Show keys' }).dataset.dockHeight).toBe('folded');
    fireEvent.click(screen.getByRole('button', { name: 'Show keys' }));
    expect(screen.getByRole('button', { name: 'Hex A' })).toBeTruthy();
  });
});

describe('panels on a tablet', () => {
  const panel = (tabletBehaviour?: 'sheet') => render(
    <>
      <MobilePanelBar />
      <ResponsivePanel id="toolbar" title="Toolbar" phone="sheet" tablet={tabletBehaviour}><div data-testid="content">toolbar</div></ResponsivePanel>
    </>
  );

  it('a sheet panel leaves the page and is reached from a 44 px button', () => {
    be(tablet(1180, 820));
    panel('sheet');
    expect(screen.queryByTestId('content')).toBeNull();
    const button = screen.getByRole('button', { name: 'Toolbar' });
    expect(button.className).toContain('min-h-[44px]');
    fireEvent.click(button);
    expect(useMobilePanelStore.getState().openPanelId).toBe('toolbar');
    expect(screen.getByTestId('content')).toBeTruthy();
  });

  it('a panel that names no tablet behaviour stays the desktop panel', () => {
    be(tablet(1180, 820));
    panel();
    expect(screen.getByTestId('content')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Toolbar' })).toBeNull();
  });

  it('a desktop gets no panel bar and the panel in place', () => {
    panel('sheet');
    expect(screen.getByTestId('content')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Toolbar' })).toBeNull();
  });
});

describe('the grid follows the cursor channel on a touch screen', () => {
  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });
  const lastScroll = () => [...posted].reverse().find((m) => m.type === 'scroll')?.x;
  function song(count: number) {
    const base = useTrackerStore.getState().patterns[0];
    const channels = Array.from({ length: count }, (_, i) => ({ ...base.channels[i % base.channels.length], id: `ch${i}`, collapsed: false }));
    useTrackerStore.setState({ patterns: [{ ...base, channels }], currentPatternIndex: 0 });
  }
  async function mount(width: number) {
    globalThis.ResizeObserver = class {
      cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) { this.cb = cb; }
      observe(el: Element) { this.cb([{ target: el, contentRect: { width, height: 500 } } as unknown as ResizeObserverEntry], this as never); }
      unobserve() {}
      disconnect() {}
    } as never;
    posted.length = 0;
    render(<div style={{ width, height: 500 }}><PatternEditorCanvas /></div>);
    await settle();
  }
  beforeEach(() => {
    HTMLCanvasElement.prototype.transferControlToOffscreen = (() => ({})) as never;
    useCursorStore.getState().moveCursorToChannelAndColumn(0, 'note');
  });

  it('phone: the header steps the channel with 44 px arrows and the grid scrolls to it', async () => {
    be(phone(390, 844));
    song(8);
    await mount(390);
    expect(lastScroll()).toBe(0);
    const next = screen.getByRole('button', { name: 'Next channel' });
    expect(next.className).toContain('min-h-[44px]');
    fireEvent.click(next);
    await settle();
    expect(useCursorStore.getState().cursor.channelIndex).toBe(1);
    expect(lastScroll()).toBeGreaterThan(0);
  });

  it('tablet: the same touch header, and every channel that fits stays in view', async () => {
    be(tablet(1180, 820));
    song(4);
    await mount(780);
    expect(screen.getByRole('button', { name: 'Next channel' }).className).toContain('min-h-[44px]');
    act(() => { useCursorStore.getState().moveCursorToChannelAndColumn(3, 'note'); });
    await settle();
    expect(lastScroll()).toBe(0);
  });

  it('the scroll never runs past the last channel', () => {
    expect(phoneChannelScroll(600, 800, 780)).toBe(20);
    expect(phoneChannelScroll(600, 800, 1200)).toBe(0);
    expect(phoneChannelScroll(200, 1600, 390)).toBe(200);
  });
});
