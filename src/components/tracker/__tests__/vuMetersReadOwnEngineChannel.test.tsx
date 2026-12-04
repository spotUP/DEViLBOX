/**
 * Owner 2026-12-04: MusicLine showed "the same vu's in all channels even empty
 * channels". MusicLineView draws one pattern canvas per channel, each with its
 * own one-column meter strip; the strip read engine channel 0 every time, so
 * every column showed channel 0. A strip with channelIndexOffset reads its own
 * engine channel.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';

const levels = [0, 0, 0.9]; // only engine channel 2 sounds
const asked: number[] = [];
vi.mock('@/engine/ToneEngine', () => ({
  getToneEngine: () => ({
    getChannelLevels: (n: number) => { asked.push(n); return levels.slice(0, n); },
    getEngineChannelLevels: () => null,
    getChannelTriggerLevels: (n: number) => new Array(n).fill(0),
    getChannelTriggerGenerations: (n: number) => new Array(n).fill(0),
  }),
}));
let onFrame: (() => boolean) | null = null;
vi.mock('@hooks/useVisualizationAnimation', () => ({
  useVisualizationAnimation: (o: { onFrame: () => boolean }) => { onFrame = o.onFrame; },
}));

import { ChannelVUMeters } from '@/components/tracker/ChannelVUMeters';
import { useSettingsStore } from '@stores';

let drawn = 0;
function fakeCtx(): CanvasRenderingContext2D {
  const ctx: CanvasRenderingContext2D = new Proxy({} as CanvasRenderingContext2D, {
    get: (_t, k) => {
      if (k === 'createLinearGradient') return () => ({ addColorStop: () => {} });
      if (k === 'fillRect' || k === 'fill' || k === 'roundRect') return () => { drawn++; };
      return () => ctx;
    },
    set: () => true,
  });
  return ctx;
}

function drawOne(offset: number): number {
  drawn = 0;
  render(<ChannelVUMeters channelOffsets={[0]} channelWidths={[100]} channelCount={1} channelIndexOffset={offset} />);
  for (let i = 0; i < 10; i++) onFrame!();
  cleanup();
  return drawn;
}

describe('a one-column meter strip for a later channel', () => {
  beforeEach(() => {
    asked.length = 0;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(fakeCtx as never);
    Object.defineProperty(HTMLCanvasElement.prototype, 'width', { configurable: true, get: () => 200 });
    Object.defineProperty(HTMLCanvasElement.prototype, 'height', { configurable: true, get: () => 200 });
    useSettingsStore.setState({ vuMeterMode: 'realtime' } as never);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('reads its own engine channel, not channel 0', () => {
    expect(drawOne(0), 'channel 0 is silent').toBe(0);
    expect(drawOne(2), 'channel 2 sounds').toBeGreaterThan(0);
    expect(asked).toContain(3);
  });
});
