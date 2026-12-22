/**
 * GF-6: two patterns side by side. The real PatternEditorCanvas is shown twice; the messages each one sends to
 * its render worker are captured, so the test sees what every pane draws.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup, fireEvent } from '@testing-library/react';

type Msg = {
  type: string; currentPatternIndex?: number; patternIndex?: number; row?: number; isPlaying?: boolean;
  cursor?: { rowIndex: number; channelIndex: number }; channelLayout?: { offsets: number[]; widths: number[] };
};
const { workers, engine } = vi.hoisted(() => ({
  workers: [] as Msg[][],
  engine: { playing: false, at: null as null | { row: number; pattern: number; position: number; time: number; duration: number }, seeks: [] as number[] },
}));
vi.mock('@engine/renderer/OffscreenBridge', () => ({
  TrackerOffscreenBridge: class {
    out: Msg[] = [];
    constructor(_f: unknown, _o: unknown) { workers.push(this.out); }
    post(m: Msg) { this.out.push(m); }
    dispose() {}
  },
}));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => new Proxy({}, { get: () => () => Promise.resolve() }) }));
vi.mock('@/engine/TrackerReplayer', () => {
  const replayer = new Proxy({}, { get: (_t, k) => {
    if (k === 'isPlaying') return () => engine.playing;
    if (k === 'getStateAtTime') return () => engine.at;
    if (k === 'seekTo') return (_p: number, row: number) => { engine.seeks.push(row); };
    return () => undefined;
  } });
  return { getTrackerReplayer: () => replayer, peekTrackerReplayer: () => replayer };
});

import '@stores';
import { PatternEditorCanvas } from '@/components/tracker/PatternEditorCanvas';
import { SplitPatternPanes } from '@/components/tracker/SplitPatternPanes';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useCursorStore } from '@stores/useCursorStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useEditorStore } from '@stores/useEditorStore';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useUIStore } from '@stores/useUIStore';
import { channelLayout } from '@/components/tracker/channelLayout';
import {
  activatePane, closePane, panesHoldTheirPatterns, paneView, playheadOwnsCursor, setPanePattern, setPlayingPattern,
  setSplitOpen, useSplitPatternStore, type PaneIndex,
} from '@stores/useSplitPatternStore';

const WIDTH = 900;
const tracker = () => useTrackerStore.getState();
const cursor = () => useCursorStore.getState();
const split = () => useSplitPatternStore.getState();
const note = (p: number, row: number, ch = 0) => tracker().patterns[p].channels[ch].rows[row].note;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });
const lastOf = (pane: PaneIndex, type: string) => [...workers[pane]].reverse().find((m) => m.type === type);

const basePatterns = structuredClone(useTrackerStore.getState().patterns);
function song(count = 3) {
  const base = basePatterns[0];
  useTrackerStore.setState({
    patterns: Array.from({ length: count }, (_, i) => ({ ...structuredClone(base), id: `p${i}`, name: `Part ${i}` })),
    patternOrder: Array.from({ length: count }, (_, i) => i),
    currentPatternIndex: 0,
    currentPositionIndex: 0,
  });
}
async function mountPanes() {
  const view = render(<SplitPatternPanes renderGrid={(pane) => <PatternEditorCanvas pane={pane} />} />);
  await settle();
  const canvases = view.container.querySelectorAll('canvas[data-imperative-canvas]');
  const press = async (pane: PaneIndex, ch: number, y = 300) => {
    const { offsets } = [...workers[pane]].reverse().find((m) => (m.channelLayout?.widths.length ?? 0) > 0)!.channelLayout!;
    const point = { clientX: offsets[ch] + 10, clientY: y, button: 0, bubbles: true };
    act(() => { fireEvent.pointerDown(canvases[pane], point); fireEvent.mouseDown(canvases[pane], point); });
    act(() => { fireEvent.pointerUp(canvases[pane], point); fireEvent.mouseUp(canvases[pane], point); });
    await settle();
  };
  return { view, press };
}

describe('two patterns side by side', () => {
  beforeEach(() => {
    HTMLCanvasElement.prototype.transferControlToOffscreen = (() => ({})) as never;
    globalThis.ResizeObserver = class {
      cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) { this.cb = cb; }
      observe(el: Element) { this.cb([{ target: el, contentRect: { width: WIDTH, height: 600 } } as unknown as ResizeObserverEntry], this as never); }
      unobserve() {}
      disconnect() {}
    } as never;
    workers.length = 0;
    engine.playing = false; engine.at = null; engine.seeks.length = 0;
    setSplitOpen(false);
    useSplitPatternStore.setState({ playingPattern: null, stacked: false });
    useTransportStore.setState({ isPlaying: false, currentRow: 0 });
    useEditorStore.setState({ followPlayback: true });
    useSettingsStore.setState({ fitAllChannelsTracker: true });
    useUIStore.setState({ trackerZoom: 100, trackerScale: 1, jingleActive: false });
    useHistoryStore.getState().clearHistory();
    song();
    useCursorStore.setState({ selection: null });
    cursor().moveCursorToRow(0);
    cursor().moveCursorToChannelAndColumn(0, 'note');
  });
  afterEach(cleanup);

  it('shows two patterns, and an edit lands in the pattern of the pane that was clicked', async () => {
    setSplitOpen(true);
    const { view, press } = await mountPanes();
    expect(workers).toHaveLength(2);
    expect(lastOf(0, 'init')!.currentPatternIndex).toBe(0);
    expect(lastOf(1, 'init')!.currentPatternIndex).toBe(1);

    const untouched = note(2, 2);
    tracker().setCell(0, 2, { note: 50 });
    await press(1, 1);
    expect(split().active).toBe(1);
    expect(cursor().cursor.channelIndex).toBe(1);
    tracker().setCell(0, 2, { note: 60 });
    expect([note(0, 2), note(1, 2), note(2, 2)]).toEqual([50, 60, untouched]);
    // Each grid still draws its own pattern after the swap.
    await settle();
    expect(lastOf(0, 'patterns')!.currentPatternIndex).toBe(0);
    expect(lastOf(1, 'patterns')!.currentPatternIndex).toBe(1);
    expect(view.container.querySelectorAll('[data-active="true"]')).toHaveLength(1);
    expect(view.getAllByText('Keyboard here')).toHaveLength(1);
  });

  it('keeps a cursor and a selection for each pane', async () => {
    setSplitOpen(true);
    cursor().moveCursorToRow(5);
    activatePane(1);
    expect(cursor().cursor.rowIndex).toBe(0);
    cursor().moveCursorToRow(9);
    cursor().startSelection();
    activatePane(0);
    expect(cursor().cursor.rowIndex).toBe(5);
    expect(cursor().selection).toBeNull();
    activatePane(1);
    expect(cursor().cursor.rowIndex).toBe(9);
    expect(cursor().selection).not.toBeNull();
  });

  it('copies in one pane, pastes in the other, and one undo takes the paste back', () => {
    setSplitOpen(true);
    tracker().setCell(0, 0, { note: 49 });
    cursor().startSelection();
    cursor().updateSelection(0, 0);
    tracker().copySelection();
    activatePane(1);
    cursor().moveCursorToRow(4);
    const before = note(1, 4);
    tracker().paste();
    expect(note(1, 4)).toBe(49);
    expect(note(0, 4)).toBe(before);
    // Undone from the other pane: there is one history.
    activatePane(0);
    tracker().undoEdit();
    expect(note(1, 4)).toBe(before);
    expect(note(0, 0)).toBe(49);
    expect(split().active).toBe(0);
  });

  it('follows the play head only in the pane whose pattern plays, and leaves the other cursor alone', async () => {
    setSplitOpen(true);
    cursor().moveCursorToRow(3);
    const { view, press } = await mountPanes();
    engine.playing = true;
    engine.at = { row: 7, pattern: 1, position: 1, time: 0, duration: 0 };
    act(() => { setPlayingPattern(1); useTransportStore.setState({ isPlaying: true, currentRow: 7 }); });
    await settle();
    expect(lastOf(1, 'playback')).toMatchObject({ row: 7, patternIndex: 1, isPlaying: true });
    expect(workers[0].filter((m) => m.type === 'playback' && (m.isPlaying || m.row !== 3))).toEqual([]);
    expect(view.getAllByText('Playing')).toHaveLength(1);

    // The active pane shows another pattern: transport rows do not move its cursor, and its keys do not seek.
    expect(playheadOwnsCursor()).toBe(false);
    act(() => useTransportStore.getState().setCurrentRow(8));
    expect(cursor().cursor.rowIndex).toBe(3);
    act(() => cursor().moveCursorToRow(4));
    expect(engine.seeks).toEqual([]);

    // The song moves on: both panes keep their pattern, the song position advances.
    act(() => { setPlayingPattern(0); expect(panesHoldTheirPatterns(2)).toBe(true); });
    expect(tracker().currentPositionIndex).toBe(2);
    expect(paneView(0).patternIndex).toBe(0);
    expect(paneView(1).patternIndex).toBe(1);
    expect(playheadOwnsCursor()).toBe(true);
    // A press in the pane at rest puts the cursor there instead of grabbing the record.
    await press(1, 1);
    expect(split().active).toBe(1);
    expect(cursor().cursor.channelIndex).toBe(1);
  });

  it('picks a pattern per pane, and closing the active pane leaves the other as the editor', () => {
    setSplitOpen(true);
    setPanePattern(1, 2);
    expect(tracker().currentPatternIndex).toBe(0);
    expect(paneView(1).patternIndex).toBe(2);
    setPanePattern(0, 1);
    expect(tracker().currentPatternIndex).toBe(1);
    closePane(0);
    expect(split().open).toBe(false);
    expect(tracker().currentPatternIndex).toBe(2);
  });

  it('the resting pane follows its pattern when patterns are deleted or shortened', () => {
    setSplitOpen(true);
    setPanePattern(1, 2);
    useTrackerStore.setState({ patterns: tracker().patterns.filter((p) => p.id !== 'p1') });
    expect(tracker().patterns[paneView(1).patternIndex].id).toBe('p2');
    useTrackerStore.setState({ patterns: tracker().patterns.slice(0, 1) });
    expect(paneView(1).patternIndex).toBe(0);
  });

  it('with one pane the grid is the ordinary editor: it shows the current pattern and publishes its layout', async () => {
    render(<PatternEditorCanvas />);
    await settle();
    expect(workers).toHaveLength(1);
    expect(channelLayout.numChannels).toBe(tracker().patterns[0].channels.length);
    act(() => tracker().setCurrentPattern(2));
    await settle();
    expect(lastOf(0, 'patterns')!.currentPatternIndex).toBe(2);
    act(() => cursor().moveCursorToRow(6));
    expect(lastOf(0, 'cursor')!.cursor!.rowIndex).toBe(6);
    setPlayingPattern(0);
    expect(playheadOwnsCursor()).toBe(true);
    expect(panesHoldTheirPatterns(1)).toBe(false);
    expect(tracker().currentPositionIndex).not.toBe(1);
  });
});
