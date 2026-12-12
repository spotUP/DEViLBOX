/**
 * Owner 2026-12-12: the enhancer's original must be drawn over the enhanced wave in the same lane at reduced
 * opacity, not in a stacked lane; progress recolours the processed part. One renderer for every view.
 */
import { describe, it, expect } from 'vitest';
import { drawSampleWaveform, COMPARE_ALPHA, type WaveformDrawOptions } from '../drawSampleWaveform';

function fakeBuffer(value: number): AudioBuffer {
  const data = Float32Array.from({ length: 400 }, (_, i) => (i % 2 ? value : value / 2));
  return { length: data.length, numberOfChannels: 1, sampleRate: 8000, duration: 0.05, getChannelData: () => data } as unknown as AudioBuffer;
}

/** Records every stroke: alpha, colour and the y range of its path. */
function recordingCtx() {
  const strokes: { alpha: number; color: string; minY: number; maxY: number }[] = [];
  let ys: number[] = [];
  const state = { globalAlpha: 1, strokeStyle: '' as unknown, fillStyle: '' as unknown };
  const stack: (typeof state)[] = [];
  const canvas = document.createElement('canvas');
  const ctx = new Proxy(state as unknown as CanvasRenderingContext2D, {
    get(target, key) {
      if (key === 'canvas') return canvas;
      if (key === 'beginPath') return () => { ys = []; };
      if (key === 'moveTo' || key === 'lineTo') return (_x: number, y: number) => { ys.push(y); };
      if (key === 'stroke') return () => { if (ys.length) strokes.push({ alpha: state.globalAlpha, color: String(state.strokeStyle), minY: Math.min(...ys), maxY: Math.max(...ys) }); };
      if (key === 'save') return () => { stack.push({ ...state }); };
      if (key === 'restore') return () => { Object.assign(state, stack.pop()); };
      if (key in state) return (target as unknown as Record<string, unknown>)[key as string];
      return () => undefined;
    },
    set(target, key, value) { (target as unknown as Record<string, unknown>)[key as string] = value; return true; },
  });
  return { ctx, strokes };
}

const base: WaveformDrawOptions = {
  audioBuffer: fakeBuffer(0.5), viewStart: 0, viewEnd: 1, selectionStart: -1, selectionEnd: -1,
  loopEnabled: false, loopStart: 0, loopEnd: 1, loopType: 'off', playbackPosition: 0, activeDrag: null,
};

describe('drawSampleWaveform compare + progress', () => {
  it('draws the original over the enhanced wave in the same lane, translucent', () => {
    const { ctx, strokes } = recordingCtx();
    drawSampleWaveform(ctx, 100, 200, { ...base, compareBuffer: fakeBuffer(-0.5) });
    const waves = strokes.filter((s) => s.minY !== s.maxY);
    const enhanced = waves.find((s) => s.minY < 100 && s.alpha === 1);
    const original = waves.find((s) => s.minY > 100);
    expect(enhanced).toBeDefined();
    expect(original?.alpha).toBe(COMPARE_ALPHA);
    // Same lane: both traces sit around the full-height centre line (y = 100), none in a half-height lane.
    expect(original!.maxY).toBeLessThan(200);
    expect(enhanced!.minY).toBeGreaterThan(0);
    expect(original!.maxY - 100).toBeCloseTo(100 - enhanced!.minY);
  });

  it('progress strokes the waveform twice, processed part first', () => {
    const { ctx, strokes } = recordingCtx();
    drawSampleWaveform(ctx, 100, 200, { ...base, progress: 0.3 });
    const waves = strokes.filter((s) => s.minY !== s.maxY);
    expect(waves).toHaveLength(2);
    expect(waves[0].color).not.toBe(waves[1].color);
  });
});
