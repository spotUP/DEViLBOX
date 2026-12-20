/**
 * The SynTracker editor sits in .synth-editor-container, which clips its overflow: without a scroller of its own the
 * lower knobs could not be reached (owner report 2026-12-20). The scroller must be outside the two-column flow.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import type { SynTrackerConfig } from '@/types/instrument';
import { SynTrackerControls } from '../SynTrackerControls';

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({}, { get: () => () => {}, set: () => true }) as never);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const phases = () => Array.from({ length: 4 }, () => ({ duration: 1, amount: 1 }));
const config = {
  volume: 64, wave: new Array(32).fill(0), envelope: phases(), filter: phases(),
  vibratoSpeed: 0, vibratoDepth: 0, vibratoWave: 0,
  morphSpeed: 0, morphStart: 0, morphEnd: 0, morphJump: 0, morphWave: 0, unread: new Array(9).fill(0),
} as unknown as SynTrackerConfig;

describe('SynTrackerControls layout', () => {
  it('keeps every knob in a two-column flow inside one scroller', () => {
    render(<SynTrackerControls config={config} onChange={() => {}} />);
    const knobs = screen.getAllByRole('slider');
    expect(knobs).toHaveLength(25);
    for (const knob of knobs) {
      const flow = knob.closest('.synth-controls-flow');
      expect(flow).not.toBeNull();
      expect(flow!.parentElement!.className).toContain('overflow-y-auto');
      expect(flow!.className).not.toContain('overflow-y-auto');
    }
  });
});
