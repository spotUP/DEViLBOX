import { describe, it, expect } from 'vitest';
import { frameOfSample } from '../../__tests__/nesMesenHarness';
import { tickAtFrame } from '../famistudioSong';

describe('NES check: frame of a Furnace write', () => {
  it('puts a tick halfway between two frames on the earlier one (The Emptyness, 64 Hz on 50 Hz)', () => {
    expect(frameOfSample(11025, 882)).toBe(12); // tick 16 = frame 12.5; Math.round says 13
    expect(frameOfSample(11026, 882)).toBe(13);
    expect(frameOfSample(0, 882)).toBeCloseTo(0); // may be -0
  });
  it('shows on every frame the tick the exporter plays there', () => {
    for (const [hz, frameHz] of [[64, 50], [56, 60], [60, 60], [50, 60]]) {
      for (let f = 0; f < 300; f++) {
        const t = tickAtFrame(f, hz / frameHz);
        // the last tick on or before frame f, and the next one is on a later frame
        expect(frameOfSample(Math.round(t * 44100 / hz * 1e6) / 1e6, 44100 / frameHz)).toBeLessThanOrEqual(f);
        expect(frameOfSample(Math.round((t + 1) * 44100 / hz * 1e6) / 1e6, 44100 / frameHz)).toBeGreaterThan(f);
      }
    }
  });
});
