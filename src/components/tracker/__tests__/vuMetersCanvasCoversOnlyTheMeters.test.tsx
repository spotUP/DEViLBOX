/**
 * PLAYBACK-CPU (owner 2026-12-29: "it's not ok that it use 150% cpu when playing"). The meter overlay was a
 * transparent canvas over the whole pattern area (2032x730 device px), cleared and handed to the compositor on every
 * frame, though the meters only reach 26 segments above the edit bar. Chrome draws on the CPU on the owner's Mac, and
 * that canvas was about a third of each frame's compositing. The canvas now covers the meters' band only; the meters
 * are drawn at the same overlay positions as before.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';

let generation = 1;
vi.mock('@/engine/ToneEngine', () => ({
  getToneEngine: () => ({
    getChannelLevels: (n: number) => new Array(n).fill(0),
    getEngineChannelLevels: () => null,
    getChannelTriggerLevels: (n: number) => new Array(n).fill(1), // every meter at its top segment
    getChannelTriggerGenerations: (n: number) => new Array(n).fill(generation),
  }),
}));
let onFrame: (() => boolean) | null = null;
vi.mock('@hooks/useVisualizationAnimation', () => ({
  useVisualizationAnimation: (o: { onFrame: () => boolean }) => { onFrame = o.onFrame; },
}));

import { ChannelVUMeters, vuMeterBand } from '@/components/tracker/ChannelVUMeters';
import { canvasPixelRatio } from '@/lib/canvasPixelRatio';
import { useSettingsStore } from '@stores';

const EDIT_ROW = { top: 300, bottom: 324 };
const REACH = 25 * 8 + 4; // 26 segments of 4 px, 4 px apart

const fills: Array<{ y: number; h: number }> = [];
const transforms: number[][] = [];
const clears: number[][] = [];

function mount() {
  const view = render(
    <div style={{ width: 800, height: 600 }}>
      <ChannelVUMeters channelOffsets={[40, 300]} channelWidths={[260, 260]} channelCount={2} editRowBand={EDIT_ROW} />
    </div>,
  );
  const canvas = view.container.querySelector('canvas.vu-meters-canvas') as HTMLCanvasElement;
  generation++;
  onFrame!();
  return canvas;
}

describe('the channel meter canvas', () => {
  beforeEach(() => {
    fills.length = 0; transforms.length = 0; clears.length = 0;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({
      setTransform: (...a: number[]) => { transforms.push(a); },
      clearRect: (...a: number[]) => { clears.push(a); },
      fillStyle: '',
      fillRect: (_x: number, y: number, _w: number, h: number) => { fills.push({ y, h }); },
    }) as never);
    useSettingsStore.setState({ vuMeterMode: 'trigger', vuMeterSwing: false, vuMeterStyle: 'segments', vuMeterMirror: false } as never);
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('is as tall as the meters above the edit bar, not as tall as the pattern area', () => {
    const canvas = mount();
    expect(canvas.style.height).toBe(`${REACH + 2}px`); // was 100 % of the pattern area
    expect(canvas.style.top).toBe(`${EDIT_ROW.top - REACH - 1}px`);
  });

  it('draws the full meter inside its canvas, at the same overlay positions: touching the edit bar, 26 segments up', () => {
    const canvas = mount();
    const top = parseFloat(canvas.style.top), bottom = top + parseFloat(canvas.style.height);
    expect(fills).toHaveLength(2 * 26);
    expect(Math.max(...fills.map((f) => f.y + f.h))).toBe(EDIT_ROW.top); // the bar's top edge
    expect(Math.min(...fills.map((f) => f.y))).toBe(EDIT_ROW.top - REACH);
    for (const f of fills) {
      expect(f.y).toBeGreaterThanOrEqual(top);
      expect(f.y + f.h).toBeLessThanOrEqual(bottom);
    }
    // Overlay coordinates are shifted up by the canvas's own top, and the clear starts there.
    const dpr = canvasPixelRatio();
    expect(transforms.at(-1)).toEqual([dpr, 0, 0, dpr, 0, -top * dpr]);
    expect(clears.at(-1)?.[1]).toBe(top);
  });

  it('reaches below the edit bar too when the meters are mirrored', () => {
    useSettingsStore.setState({ vuMeterMirror: true } as never);
    const canvas = mount();
    const top = parseFloat(canvas.style.top), bottom = top + parseFloat(canvas.style.height);
    expect(Math.max(...fills.map((f) => f.y + f.h))).toBe(EDIT_ROW.bottom + REACH);
    expect(bottom).toBeGreaterThanOrEqual(EDIT_ROW.bottom + REACH);
    expect(bottom).toBeLessThanOrEqual(EDIT_ROW.bottom + REACH + 1);
  });

  it('keeps the whole area in fill style, which reaches the top edge', () => {
    useSettingsStore.setState({ vuMeterStyle: 'fill' } as never);
    const canvas = mount();
    expect(canvas.style.height).toBe('100%');
    expect(canvas.style.top).toBe('0px');
    expect(transforms.at(-1)?.[5]).toBe(-0);
  });

  it('follows the meter size of the look and of a fitted pattern', () => {
    expect(vuMeterBand(EDIT_ROW, 1, false, 'segments')).toEqual({ top: 95, height: 206 });
    expect(vuMeterBand(EDIT_ROW, 0.5, false, 'segments')).toEqual({ top: 197, height: 104 });
    expect(vuMeterBand({ top: 50, bottom: 74 }, 1, false, 'segments')).toEqual({ top: 0, height: 51 }); // never above the overlay
    expect(vuMeterBand(EDIT_ROW, 1, true, 'fill')).toBeNull();
  });
});
