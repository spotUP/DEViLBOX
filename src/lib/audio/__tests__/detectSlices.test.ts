/**
 * detectSlices: the one Detect path the Beat Slicer panel and the MCP slice_instrument tool share.
 * The cap comes from the free slots when none is typed, and hand-set hit types survive a re-detect.
 */
import { describe, it, expect, vi } from 'vitest';
import { detectSlices } from '../BeatSliceAnalyzer';
import { chopResultMessage } from '../breakPatternToTracker';
import { DEFAULT_BEAT_SLICE_CONFIG } from '../../../types/beatSlicer';

vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({}, { get: () => () => undefined }),
}));

const SR = 48000;
const ms = (t: number): number => Math.round((t * SR) / 1000);

/** Five equal decaying noise bursts, 200 ms apart. */
function fiveHits(): AudioBuffer {
  const d = new Float32Array(ms(1200));
  let s = 12345;
  for (const t of [100, 300, 500, 700, 900]) {
    for (let i = 0; i < ms(150); i++) {
      s = (s * 1664525 + 1013904223) >>> 0;
      d[ms(t) + i] += 0.9 * Math.exp(-i / ms(30)) * (s / 2 ** 31 - 1);
    }
  }
  return { sampleRate: SR, length: d.length, numberOfChannels: 1, duration: d.length / SR, getChannelData: () => d } as unknown as AudioBuffer;
}

describe('detectSlices', () => {
  it('caps at the free slots when no max is typed', () => {
    const all = detectSlices(fiveHits(), DEFAULT_BEAT_SLICE_CONFIG, 120, [], null);
    expect(all.length).toBeGreaterThanOrEqual(5);
    expect(detectSlices(fiveHits(), DEFAULT_BEAT_SLICE_CONFIG, 120, [], { free: 3 }).length).toBeLessThanOrEqual(3);
  });

  it('keeps a hand-set hit type on the slice at the same start', () => {
    const first = detectSlices(fiveHits(), DEFAULT_BEAT_SLICE_CONFIG, 120, [], null);
    const typed = first.map((s, i) => (i === 1 ? { ...s, hitClass: 'snare' as const } : s));
    const again = detectSlices(fiveHits(), DEFAULT_BEAT_SLICE_CONFIG, 120, typed, null);
    expect(again[1].hitClass).toBe('snare');
    expect(again[0].hitClass).toBeUndefined();
  });
});

describe('chopResultMessage', () => {
  const base = { patterns: 2, hits: 40, bpm: 170.4, breakBars: 2, replaced: false };
  it('reports replace, forced append and plain append with the panel text', () => {
    expect(chopResultMessage({ ...base, replaced: true }, 8)).toEqual({
      level: 'success', text: 'Replaced the last generated 2 patterns (8 bars, 40 hits). Break: 2 bars; song tempo set to 170 BPM',
    });
    expect(chopResultMessage({ ...base, appendedReason: 'they were edited' }, 8).level).toBe('warning');
    expect(chopResultMessage(base, 16).text).toBe('Added at the end of the song: 2 patterns (16 bars, 40 hits). Break: 2 bars; song tempo set to 170 BPM');
  });
});
