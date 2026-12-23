/**
 * Each pattern editor worker holds one WebGL context. Song loads must reuse it, and the visual
 * background (which needs a translucent canvas) must replace it, never add one.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';

type Msg = { type: string; x?: number; uiState?: { trackerVisualBg: boolean } };
const inits: Msg[] = [];
let live = 0;
vi.mock('@engine/renderer/OffscreenBridge', () => ({
  TrackerOffscreenBridge: class {
    constructor(_f: unknown, _o: unknown) { live++; }
    post(m: Msg) { if (m.type === 'init') inits.push(m); }
    dispose() { live--; }
  },
}));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => new Proxy({}, { get: () => () => Promise.resolve() }) }));
vi.mock('@/engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => new Proxy({}, { get: (_t, k) => (k === 'isPlaying' ? () => false : () => undefined) }),
  peekTrackerReplayer: () => null,
}));
vi.mock('@/components/tracker/TrackerVisualBackground', () => ({ TrackerVisualBackground: () => null }));

import '@stores';
import { PatternEditorCanvas } from '@/components/tracker/PatternEditorCanvas';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useSettingsStore } from '@stores/useSettingsStore';

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });
const canvases = () => document.querySelectorAll('canvas[data-imperative-canvas]').length;

describe('WebGL contexts of the pattern editor', () => {
  beforeEach(async () => {
    HTMLCanvasElement.prototype.transferControlToOffscreen = (() => ({})) as never;
    globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as never;
    useSettingsStore.setState({ trackerVisualBg: false });
    inits.length = 0; live = 0;
    render(<div style={{ width: 1900, height: 600 }}><PatternEditorCanvas /></div>);
    await settle();
  });
  afterEach(() => { cleanup(); useSettingsStore.setState({ trackerVisualBg: false }); });

  it('keeps the same one over five song loads', async () => {
    const base = useTrackerStore.getState().patterns[0];
    for (let song = 0; song < 5; song++) {
      const channels = Array.from({ length: 3 + song }, (_, i) => ({ ...base.channels[i % base.channels.length], id: `s${song}c${i}` }));
      await act(async () => { useTrackerStore.setState({ patterns: [{ ...base, id: `s${song}`, channels }], currentPatternIndex: 0 }); });
      await settle();
    }
    expect([inits.length, live, canvases()]).toEqual([1, 1, 1]);
  });

  it('replaces it when the visual background is switched, and frees it on unmount', async () => {
    await act(async () => { useSettingsStore.setState({ trackerVisualBg: true }); });
    await settle();
    expect(inits.map((m) => m.uiState?.trackerVisualBg)).toEqual([false, true]);
    expect([live, canvases()]).toEqual([1, 1]);
    cleanup();
    expect(live).toBe(0);
  });
});
