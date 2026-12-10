/**
 * FIT-ALL-CHANNELS (owner 2026-10-14), DJ deck pattern views: a deck showing a
 * song with more channels than fit its width used to clip the right-hand
 * channels. The view now draws the pattern at a smaller scale so every channel
 * fits (Settings: "Fit all channels on the decks"), never enlarging.
 *
 * The real ReadOnlyPatternCanvas (DeckPatternDisplay's pattern canvas), its
 * messages to the render worker captured; the width comes from a stubbed
 * ResizeObserver. The fit maths is tested in tracker/__tests__/fitChannelScale.test.ts.
 */
import '@/engine/dj/DJEngine'; // the mock first, alone: it must be registered before the store/engine import cycle starts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

type Msg = { type: string; width?: number; w?: number; dpr?: number; layout?: { offsets: number[]; widths: number[] } };
const posted: Msg[] = [];
vi.mock('@engine/renderer/OffscreenBridge', () => ({
  OffscreenBridge: class { constructor(_f: unknown, _o: unknown) {} post(m: Msg) { posted.push(m); } dispose() {} },
}));
vi.mock('@/workers/readonly-pattern.worker.ts?worker', () => ({ default: class {} }));
// DJ-ZOOM-CONTROLS-REMOVE: the real DeckPatternDisplay is mounted below; its deck is a fake engine.
const holder = vi.hoisted(() => ({ song: null as unknown }));
vi.mock('@/engine/dj/DJEngine', () => ({
  getDJEngine: () => ({ getDeck: () => ({ replayer: { getSong: () => holder.song }, getChannelWaveforms: () => null }) }),
}));
vi.mock('@/components/visualization/DJOscilloscope', () => ({ DJOscilloscope: () => null }));

import { render, cleanup, act } from '@testing-library/react';
import type { Pattern } from '@/types';
import { ReadOnlyPatternCanvas } from '@/components/tracker/ReadOnlyPatternCanvas';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { DeckPatternDisplay } from '../DeckPatternDisplay';
import { useDJStore } from '@/stores/useDJStore';

// 8 channels: since 9b288e41be a song without effectCols draws one effect column, so 6 channels (860 px) fit 900 px.
const WIDTH = 900;

function pattern(nc: number): Pattern {
  return { id: 'p', length: 16, channels: Array.from({ length: nc }, (_, c) => ({ id: `c${c}`, rows: [] })) } as unknown as Pattern;
}

async function mount(nc: number) {
  posted.length = 0;
  const view = render(<div style={{ width: WIDTH, height: 300 }}><ReadOnlyPatternCanvas pattern={pattern(nc)} currentRow={0} numChannels={nc} /></div>);
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  return view;
}

/** What the worker was told, reduced to the scale it draws at (its canvas is WIDTH / scale wide). */
function workerView() {
  const resize = [...posted].reverse().find((m) => m.type === 'resize')!;
  const layout = [...posted].reverse().find((m) => m.layout && m.layout.widths.length > 0)!.layout!;
  const scale = WIDTH / resize.w!;
  const last = layout.offsets.length - 1;
  return { scale, end: layout.offsets[last] + layout.widths[last], canvasWidth: resize.w! };
}

describe('a deck pattern view fits every channel to its width', () => {
  beforeEach(() => {
    HTMLCanvasElement.prototype.transferControlToOffscreen = (() => ({})) as never;
    globalThis.ResizeObserver = class {
      cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) { this.cb = cb; }
      observe(el: Element) { this.cb([{ target: el, contentRect: { width: WIDTH, height: 300 } } as unknown as ResizeObserverEntry], this as never); }
      unobserve() {}
      disconnect() {}
    } as never;
    useSettingsStore.setState({ fitAllChannelsDeck: true });
  });
  afterEach(cleanup);

  it('8 channels shrink to fit, 4 keep their size, and the setting off clips as before', async () => {
    let view = await mount(8);
    let v = workerView();
    expect(v.scale).toBeLessThan(1);
    expect(v.end).toBeLessThanOrEqual(v.canvasWidth); // the worker's last channel ends inside its canvas
    view.unmount(); cleanup();

    view = await mount(4);
    v = workerView();
    expect(v.scale).toBe(1);
    view.unmount(); cleanup();

    useSettingsStore.setState({ fitAllChannelsDeck: false });
    view = await mount(8);
    v = workerView();
    expect(v.scale).toBe(1);
    expect(v.end).toBeGreaterThan(v.canvasWidth);
    view.unmount(); cleanup();
  });

  it('the deck pattern view fits all channels with no zoom slider or Fit control on it', async () => {
    // Decks always fit: the zoom setting is gone from the store, and the view draws no zoom controls.
    expect('deckPatternZoom' in useSettingsStore.getState()).toBe(false);
    holder.song = {
      songPositions: [0], numChannels: 8,
      patterns: [{ id: 'p0', length: 16, channels: Array.from({ length: 8 }, (_, c) => ({
        id: `c${c}`, rows: c === 0 ? [{ note: 49, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }] : [],
      })) }],
    };
    useDJStore.getState().setDeckState('A', { fileName: 'x.mod', playbackMode: 'audio', isPlaying: false, totalPositions: 1, songPos: 0, pattPos: 0 });
    useSettingsStore.setState({ showUnusedChannels: true });
    posted.length = 0;
    const { container, queryByText, queryAllByRole } = render(<div style={{ width: WIDTH, height: 300 }}><DeckPatternDisplay deckId="A" /></div>);
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(container.querySelector('canvas')).not.toBeNull(); // the pattern view is up, so the absence below means something
    expect(workerView().scale).toBeLessThan(1);
    expect(queryByText('Zoom')).toBeNull();
    expect(queryByText('Fit')).toBeNull();
    expect(queryAllByRole('slider')).toHaveLength(0);
    expect(container.querySelector('button')).toBeNull();
    useDJStore.getState().setDeckState('A', { fileName: null });
  });
});
